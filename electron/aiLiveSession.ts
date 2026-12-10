import type { BrowserWindow } from "electron";
import { loadAiSettings, loadStoredGeminiApiKey } from "./aiStore";
import {
  GEMINI_LIVE_MODEL,
  buildLiveFunctionDeclarations,
  buildLiveSystemInstruction,
} from "./aiTools";
import { formatGeminiError, loadGenAiModule } from "./genAiLoader";
import { searchLocalFilesWithAi } from "./localFileFinder";
import { isPathWithinApprovedFolders } from "./localFileFinderLogic";
import { searchOutlookAttachments } from "./outlookClient";
import type { AiActionCall, AiDocumentContext, AiLiveEvent } from "./types";

type LiveSessionHandle = Awaited<
  ReturnType<InstanceType<Awaited<ReturnType<typeof loadGenAiModule>>["GoogleGenAI"]>["live"]["connect"]>
>;

interface ActiveSessionEntry {
  win: BrowserWindow;
  session: LiveSessionHandle;
}

export class AiLiveSessionManager {
  private sessions = new Map<number, ActiveSessionEntry>();

  private emit(win: BrowserWindow, event: AiLiveEvent): void {
    if (!win.isDestroyed()) {
      win.webContents.send("ai:live-event", event);
    }
  }

  async start(
    win: BrowserWindow,
    docContext: AiDocumentContext
  ): Promise<{ ok: boolean; error?: string }> {
    const winId = win.id;
    await this.stop(winId);

    const apiKey = loadStoredGeminiApiKey();
    if (!apiKey) {
      return { ok: false, error: "Add your Gemini API key in AI Settings first." };
    }

    const settings = loadAiSettings();
    this.emit(win, { type: "status", status: "connecting" });

    try {
      const { GoogleGenAI, Modality } = await loadGenAiModule();
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: "v1beta" },
      });

      const session = await ai.live.connect({
        model: GEMINI_LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: settings.voiceName || "Aoede",
              },
            },
          },
          systemInstruction: buildLiveSystemInstruction(docContext),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [
            {
              functionDeclarations: buildLiveFunctionDeclarations() as never,
            },
          ],
        },
        callbacks: {
          onopen: () => {
            this.emit(win, { type: "status", status: "connected" });
          },
          onmessage: (msg) => {
            void this.handleServerMessage(win, msg);
          },
          onerror: (err) => {
            const msgText = formatGeminiError((err as { message?: string })?.message ?? err);
            this.emit(win, { type: "error", message: msgText });
            this.emit(win, { type: "status", status: "error", message: msgText });
          },
          onclose: () => {
            this.sessions.delete(winId);
            this.emit(win, { type: "status", status: "closed" });
          },
        },
      });

      if (win.isDestroyed()) {
        session.close();
        return { ok: false, error: "Window closed" };
      }

      this.sessions.set(winId, { win, session });
      this.emit(win, { type: "status", status: "connected" });
      return { ok: true };
    } catch (err) {
      const message = formatGeminiError(err);
      this.emit(win, { type: "status", status: "error", message });
      return { ok: false, error: message };
    }
  }

  private async handleServerMessage(win: BrowserWindow, msg: unknown): Promise<void> {
    const entry = this.sessions.get(win.id);
    if (!entry) return;

    const serverMsg = msg as {
      serverContent?: {
        interrupted?: boolean;
        turnComplete?: boolean;
        inputTranscription?: { text?: string };
        outputTranscription?: { text?: string };
        modelTurn?: {
          parts?: Array<{
            inlineData?: { data?: string; mimeType?: string };
          }>;
        };
      };
      toolCall?: {
        functionCalls?: Array<{
          id?: string;
          name?: string;
          args?: Record<string, unknown>;
        }>;
      };
    };

    const sc = serverMsg.serverContent;
    if (sc) {
      if (sc.interrupted) {
        this.emit(win, { type: "interrupted" });
      }
      if (sc.inputTranscription?.text) {
        this.emit(win, { type: "input_transcript", text: sc.inputTranscription.text });
      }
      if (sc.outputTranscription?.text) {
        this.emit(win, { type: "output_transcript", text: sc.outputTranscription.text });
      }
      if (sc.modelTurn?.parts) {
        for (const part of sc.modelTurn.parts) {
          if (part.inlineData?.data) {
            this.emit(win, { type: "audio", data: part.inlineData.data });
          }
        }
      }
      if (sc.turnComplete) {
        this.emit(win, { type: "turn_complete" });
      }
    }

    const calls = serverMsg.toolCall?.functionCalls;
    if (calls && calls.length > 0) {
      const settings = loadAiSettings();
      const rendererCalls: AiActionCall[] = [];
      const mainHandledResponses: Array<{
        id?: string;
        name: string;
        response: Record<string, unknown>;
      }> = [];

      for (let i = 0; i < calls.length; i += 1) {
        const fc = calls[i];
        const name = fc.name || "";
        const id = fc.id || `live-call-${Date.now()}-${i}`;
        const args = (fc.args && typeof fc.args === "object" ? fc.args : {}) as Record<
          string,
          unknown
        >;

        if (name === "search_local_files") {
          const query = String(args.query ?? "").trim();
          const res = await searchLocalFilesWithAi(query, settings.searchFolders);
          this.emit(win, {
            type: "tool_call",
            calls: [],
            localFiles: res.matches,
          });
          mainHandledResponses.push({
            id,
            name,
            response: {
              ok: res.ok,
              matches: res.matches.map((m) => ({
                name: m.name,
                path: m.path,
                folder: m.folder,
                reason: m.reason,
              })),
            },
          });
        } else if (name === "search_outlook_emails") {
          const query = String(args.query ?? "").trim();
          const res = await searchOutlookAttachments(query);
          if (res.ok && res.items.length > 0) {
            this.emit(win, {
              type: "tool_call",
              calls: [],
              outlookAttachments: res.items,
            });
          }
          mainHandledResponses.push({
            id,
            name,
            response: res.ok
              ? {
                  ok: true,
                  attachments: res.items.slice(0, 8).map((a) => ({
                    messageId: a.messageId,
                    attachmentId: a.attachmentId,
                    filename: a.name,
                    subject: a.subject,
                    from: a.fromName,
                    date: a.receivedDateTime.slice(0, 10),
                  })),
                }
              : { ok: false, error: res.error || "Sign in with Microsoft 365 first." },
          });
        } else if (name === "open_local_file") {
          const filePath = String(args.filePath ?? "");
          if (isPathWithinApprovedFolders(filePath, settings.searchFolders)) {
            rendererCalls.push({ id, name, args });
          } else {
            mainHandledResponses.push({
              id,
              name,
              response: { ok: false, error: "Path is outside approved search folders." },
            });
          }
        } else if (name) {
          rendererCalls.push({ id, name, args });
        }
      }

      if (mainHandledResponses.length > 0) {
        try {
          entry.session.sendToolResponse({
            functionResponses: mainHandledResponses,
          });
        } catch {
          // Ignore send failure on closing socket
        }
      }

      if (rendererCalls.length > 0) {
        this.emit(win, { type: "tool_call", calls: rendererCalls });
      }
    }
  }

  sendAudio(winId: number, base64Pcm16k: string): void {
    const entry = this.sessions.get(winId);
    if (!entry) return;
    try {
      entry.session.sendRealtimeInput({
        audio: {
          data: base64Pcm16k,
          mimeType: "audio/pcm;rate=16000",
        },
      });
    } catch {
      // Ignore send failure on closing socket
    }
  }

  sendText(winId: number, text: string): void {
    const entry = this.sessions.get(winId);
    if (!entry || !text.trim()) return;
    try {
      entry.session.sendRealtimeInput({ text: text.trim() });
    } catch {
      // Ignore
    }
  }

  sendToolResults(
    winId: number,
    results: Array<{ id: string; name: string; response: Record<string, unknown> }>
  ): void {
    const entry = this.sessions.get(winId);
    if (!entry || results.length === 0) return;
    try {
      entry.session.sendToolResponse({
        functionResponses: results.map((r) => ({
          id: r.id,
          name: r.name,
          response: r.response,
        })),
      });
    } catch {
      // Ignore
    }
  }

  async stop(winId: number): Promise<void> {
    const entry = this.sessions.get(winId);
    if (!entry) return;
    this.sessions.delete(winId);
    try {
      entry.session.close();
    } catch {
      // Ignore close failure
    }
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.stop(id);
    }
  }
}
