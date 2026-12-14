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
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden text-[#1c1915]">
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div>
            <h2 className="font-egan-display text-sm font-semibold">Signatures &amp; Local Stamps</h2>
            <p className="text-xs text-[#cfc4b3]">Saved locally on your machine &mdash; zero accounts or cloud sync.</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#16304a] text-[#cfc4b3] hover:text-[#fffaf3] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex gap-2 bg-[#ede6d9] border-b border-[#cfc4b3]">
          {[
            { id: "saved", text: `Saved (${stamps.length})` },
            { id: "draw", text: "Draw Signature" },
            { id: "text", text: "Text Stamp" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
                tab === t.id
                  ? "border-[#0c1f33] text-[#0c1f33] bg-[#fffaf3]"
                  : "border-transparent text-[#6b6459] hover:text-[#1c1915]"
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
                  <PenTool className="w-8 h-8 text-[#a67c3d] mx-auto" />
                  <p className="text-xs text-[#6b6459]">
                    No saved signatures or stamps yet. Draw one, upload an image, or create a text stamp.
                  </p>
                  <div className="flex justify-center gap-2">
                    <button
                      onClick={() => setTab("draw")}
                      className="px-3 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-xs font-medium cursor-pointer"
                    >
                      Draw Signature
                    </button>
                    <label className="px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer flex items-center gap-1.5">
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
                          className={`group relative p-3 border cursor-pointer transition ${
                            active
                              ? "border-[#a67c3d] bg-[#c4a265]/20"
                              : "border-[#cfc4b3] bg-[#f6f1e8] hover:border-[#a67c3d]"
                          }`}
                        >
                          <div className="h-14 bg-white border border-[#d9d0c2] flex items-center justify-center p-2 overflow-hidden">
                            {s.imageDataUrl ? (
                              <img src={s.imageDataUrl} alt={s.label} className="max-h-full max-w-full object-contain" />
                            ) : (
                              <span
                                style={{ color: s.color || "#b91c1c", borderColor: s.color || "#b91c1c" }}
                                className="px-2 py-0.5 border-2 text-xs font-bold tracking-wider"
                              >
                                {s.text}
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#1c1915] truncate">{s.label}</span>
                            {active && <Check className="w-3.5 h-3.5 text-[#2f5d50] shrink-0" />}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onSaveStamps(stamps.filter((item) => item.id !== s.id));
                            }}
                            title="Delete saved stamp"
                            className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1 bg-[#fffaf3] border border-[#cfc4b3] text-[#6b6459] hover:text-[#8f3d32] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#d9d0c2]">
                    <label className="px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Image</span>
                      <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleUploadImage} />
                    </label>
                    <button
                      onClick={() => setTab("draw")}
                      className="px-3 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#c4a265]" />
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
                  <label className="block text-[11px] text-[#6b6459] mb-1">Label</label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6b6459] mb-1">Type &amp; Ink</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as "signature" | "initials")}
                      className="flex-1 px-2 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915]"
                    >
                      <option value="signature">Signature</option>
                      <option value="initials">Initials</option>
                    </select>
                    <button
                      onClick={() => setInkColor("#0f172a")}
                      className={`w-6 h-6 rounded-full bg-slate-900 border-2 cursor-pointer ${
                        inkColor === "#0f172a" ? "border-[#c4a265] scale-110" : "border-[#cfc4b3]"
                      }`}
                      title="Black Ink"
                    />
                    <button
                      onClick={() => setInkColor("#1d4ed8")}
                      className={`w-6 h-6 rounded-full bg-blue-700 border-2 cursor-pointer ${
                        inkColor === "#1d4ed8" ? "border-[#c4a265] scale-110" : "border-[#cfc4b3]"
                      }`}
                      title="Blue Ink"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-white border-2 border-[#cfc4b3] overflow-hidden">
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
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  onClick={handleSaveDrawing}
                  disabled={!hasInk}
                  className="px-4 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold cursor-pointer"
                >
                  Save &amp; Use
                </button>
              </div>
            </div>
          )}

          {tab === "text" && (
            <div className="space-y-4">
              <div>
                <label className="block text-[11px] text-[#6b6459] mb-1">Stamp Text</label>
                <input
                  type="text"
                  value={stampText}
                  onChange={(e) => setStampText(e.target.value)}
                  placeholder="e.g. APPROVED, COPY, Egan Financial Group"
                  className="w-full px-3 py-2 bg-[#f6f1e8] border border-[#cfc4b3] text-sm text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-[#6b6459]">Color:</span>
                {["#b91c1c", "#1d4ed8", "#047857", "#0f172a"].map((c) => (
                  <button
                    key={c}
                    onClick={() => setStampColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                      stampColor === c ? "border-[#0c1f33] scale-110" : "border-[#cfc4b3]"
                    }`}
                  />
                ))}
              </div>

              <div className="bg-white border border-[#cfc4b3] p-4 flex items-center justify-center">
                <span
                  style={{ color: stampColor, borderColor: stampColor }}
                  className="px-3 py-1 border-2 font-bold tracking-wider text-sm"
                >
                  {stampText || "PREVIEW"}
                </span>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleSaveTextStamp}
                  disabled={!stampText.trim()}
                  className="px-4 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold cursor-pointer"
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
