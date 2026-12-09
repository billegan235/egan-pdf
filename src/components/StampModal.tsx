import React, { useRef, useState } from "react";
import { Check, Eraser, PenTool, Plus, Trash2, Upload, X } from "lucide-react";
import type { SavedStamp } from "../../electron/types";
import { nextId } from "../lib/pdfEngine";

interface StampModalProps {
  stamps: SavedStamp[];
  activeStampId: string | null;
  onSelectStamp: (stamp: SavedStamp) => void;
  onSaveStamps: (stamps: SavedStamp[]) => void;
  onClose: () => void;
}

export const StampModal: React.FC<StampModalProps> = ({
  stamps,
  activeStampId,
  onSelectStamp,
  onSaveStamps,
  onClose,
}) => {
  const [tab, setTab] = useState<"saved" | "draw" | "text">("saved");
  const [label, setLabel] = useState("My Signature");
  const [kind, setKind] = useState<"signature" | "initials">("signature");
  const [inkColor, setInkColor] = useState("#0f172a");
  const [hasInk, setHasInk] = useState(false);

  const [stampText, setStampText] = useState("APPROVED");
  const [stampColor, setStampColor] = useState("#b91c1c");

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
  };

  const handleSaveDrawing = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasInk) return;
    const dataUrl = canvas.toDataURL("image/png");
    const created: SavedStamp = {
      id: nextId("stamp"),
      label: label.trim() || (kind === "signature" ? "Signature" : "Initials"),
      kind,
      imageDataUrl: dataUrl,
    };
    const updated = [...stamps, created];
    onSaveStamps(updated);
    onSelectStamp(created);
    onClose();
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      const created: SavedStamp = {
        id: nextId("stamp"),
        label: file.name.replace(/\.[^.]+$/, ""),
        kind: "signature",
        imageDataUrl: dataUrl,
      };
      const updated = [...stamps, created];
      onSaveStamps(updated);
      onSelectStamp(created);
      onClose();
    };
    reader.readAsDataURL(file);
  };

  const handleSaveTextStamp = () => {
    const clean = stampText.trim();
    if (!clean) return;
    const created: SavedStamp = {
      id: nextId("stamp"),
      label: clean,
      kind: "text",
      text: clean,
      color: stampColor,
    };
    const updated = [...stamps, created];
    onSaveStamps(updated);
    onSelectStamp(created);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Signatures &amp; Local Stamps</h2>
            <p className="text-xs text-slate-400">Saved locally on your machine — zero accounts or cloud sync.</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex gap-2 border-b border-slate-800">
          {[
            { id: "saved", text: `Saved (${stamps.length})` },
            { id: "draw", text: "Draw Signature" },
            { id: "text", text: "Text Stamp" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
                tab === t.id
                  ? "border-sky-500 text-sky-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.text}
            </button>
          ))}
        </div>

        <div className="p-5">
          {tab === "saved" && (
            <div className="space-y-3">
              {stamps.length === 0 ? (
                <div className="text-center py-8 space-y-3">
                  <PenTool className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs text-slate-400">
                    No saved signatures or stamps yet. Draw one, upload an image, or create a text stamp.
                  </p>
                  <div className="flex justify-center gap-2">
                    <button
                      onClick={() => setTab("draw")}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
                    >
                      Draw Signature
                    </button>
                    <label className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload PNG/JPG</span>
                      <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleUploadImage} />
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                    {stamps.map((s) => {
                      const active = s.id === activeStampId;
                      return (
                        <div
                          key={s.id}
                          onClick={() => {
                            onSelectStamp(s);
                            onClose();
                          }}
                          className={`group relative rounded-xl p-3 border cursor-pointer transition ${
                            active
                              ? "border-sky-500 bg-sky-500/15"
                              : "border-slate-700 bg-slate-800/50 hover:border-slate-500"
                          }`}
                        >
                          <div className="h-14 bg-white rounded-lg flex items-center justify-center p-2 overflow-hidden">
                            {s.imageDataUrl ? (
                              <img src={s.imageDataUrl} alt={s.label} className="max-h-full max-w-full object-contain" />
                            ) : (
                              <span
                                style={{ color: s.color || "#b91c1c", borderColor: s.color || "#b91c1c" }}
                                className="px-2 py-0.5 border-2 rounded text-xs font-bold tracking-wider"
                              >
                                {s.text}
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-xs text-slate-200 truncate">{s.label}</span>
                            {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onSaveStamps(stamps.filter((item) => item.id !== s.id));
                            }}
                            title="Delete saved stamp"
                            className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1 rounded bg-slate-900/90 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                    <label className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Image</span>
                      <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleUploadImage} />
                    </label>
                    <button
                      onClick={() => setTab("draw")}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Signature</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "draw" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Label</label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Type &amp; Ink</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as "signature" | "initials")}
                      className="flex-1 px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="signature">Signature</option>
                      <option value="initials">Initials</option>
                    </select>
                    <button
                      onClick={() => setInkColor("#0f172a")}
                      className={`w-6 h-6 rounded-full bg-slate-900 border-2 cursor-pointer ${
                        inkColor === "#0f172a" ? "border-sky-400" : "border-slate-600"
                      }`}
                      title="Black Ink"
                    />
                    <button
                      onClick={() => setInkColor("#1d4ed8")}
                      className={`w-6 h-6 rounded-full bg-blue-700 border-2 cursor-pointer ${
                        inkColor === "#1d4ed8" ? "border-sky-400" : "border-slate-600"
                      }`}
                      title="Blue Ink"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-700 overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={680}
                  height={220}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="w-full h-40 touch-none cursor-crosshair block"
                />
              </div>

              <div className="flex items-center justify-between">
                <button
                  onClick={clearCanvas}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  onClick={handleSaveDrawing}
                  disabled={!hasInk}
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  Save &amp; Use
                </button>
              </div>
            </div>
          )}

          {tab === "text" && (
            <div className="space-y-4">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Stamp Text</label>
                <input
                  type="text"
                  value={stampText}
                  onChange={(e) => setStampText(e.target.value)}
                  placeholder="e.g. APPROVED, COPY, Egan Financial Group"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Color:</span>
                {["#b91c1c", "#1d4ed8", "#047857", "#0f172a"].map((c) => (
                  <button
                    key={c}
                    onClick={() => setStampColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                      stampColor === c ? "border-white scale-110" : "border-transparent"
                    }`}
                  />
                ))}
              </div>

              <div className="bg-white rounded-xl p-4 flex items-center justify-center">
                <span
                  style={{ color: stampColor, borderColor: stampColor }}
                  className="px-3 py-1 border-2 rounded font-bold tracking-wider text-sm"
                >
                  {stampText || "PREVIEW"}
                </span>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleSaveTextStamp}
                  disabled={!stampText.trim()}
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  Save &amp; Use Stamp
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
