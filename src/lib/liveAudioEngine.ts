function float32ToResampledInt16(
  input: Float32Array,
  fromRate: number,
  toRate = 16000
): Int16Array {
  if (fromRate === toRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(input.length - 1, idx + 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

export class LiveAudioEngine {
  private micStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;
  private bufferedSamples: number[] = [];

  private outputCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private micRequestSeq = 0;

  async startMic(onChunk: (base64Pcm16k: string) => void): Promise<void> {
    const seq = ++this.micRequestSeq;
    this.stopMic(false);
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (seq !== this.micRequestSeq) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.micStream = stream;

    const inputCtx = new AudioContext();
    if (seq !== this.micRequestSeq) {
      void inputCtx.close().catch(() => {});
      for (const track of stream.getTracks()) track.stop();
      this.micStream = null;
      return;
    }
    this.inputCtx = inputCtx;
    if (inputCtx.state === "suspended") {
      await inputCtx.resume().catch(() => {});
    }
    if (seq !== this.micRequestSeq) {
      this.stopMic(false);
      return;
    }
    const source = inputCtx.createMediaStreamSource(stream);
    this.sourceNode = source;

    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    this.processorNode = processor;

    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;
    this.muteGain = silentGain;

    this.bufferedSamples = [];
    processor.onaudioprocess = (event) => {
      const channelData = event.inputBuffer.getChannelData(0);
      const pcm16 = float32ToResampledInt16(channelData, inputCtx.sampleRate, 16000);
      for (let i = 0; i < pcm16.length; i += 1) {
        this.bufferedSamples.push(pcm16[i]);
      }
      // Send ~100ms chunks (1600 samples at 16 kHz)
      while (this.bufferedSamples.length >= 1600) {
        const slice = new Int16Array(this.bufferedSamples.splice(0, 1600));
        onChunk(int16ToBase64(slice));
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);
  }

  playPcm24k(base64Pcm24k: string): void {
    if (!base64Pcm24k) return;
    if (!this.outputCtx || this.outputCtx.state === "closed") {
      this.outputCtx = new AudioContext();
      this.nextPlayTime = this.outputCtx.currentTime;
    }
    const ctx = this.outputCtx;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const int16 = base64ToInt16(base64Pcm24k);
    if (int16.length === 0) return;

    const buffer = ctx.createBuffer(1, int16.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < int16.length; i += 1) {
      channel[i] = int16[i] / 32768;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + buffer.duration;

    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };
  }

  clearPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextPlayTime = this.outputCtx.currentTime;
    } else {
      this.nextPlayTime = 0;
    }
  }

  private stopMic(invalidatePending = true): void {
    if (invalidatePending) {
      this.micRequestSeq += 1;
    }
    this.bufferedSamples = [];
    if (this.processorNode) {
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode.onaudioprocess = null;
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.muteGain) {
      try {
        this.muteGain.disconnect();
      } catch {
        // ignore
      }
      this.muteGain = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
  }

  stop(): void {
    this.stopMic();
    this.clearPlayback();
    if (this.outputCtx) {
      void this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
  }
}
