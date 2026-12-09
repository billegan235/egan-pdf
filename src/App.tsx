import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OpenFileResult, SavedStamp, UpdateStatus } from "../electron/types";
import { ContinuousViewer } from "./components/ContinuousViewer";
import { EncompassDrawer } from "./components/EncompassDrawer";
import { ScanCleanupModal } from "./components/ScanCleanupModal";
import { SideBySideModal } from "./components/SideBySideModal";
import { StampModal } from "./components/StampModal";
import { ThumbnailRail } from "./components/ThumbnailRail";
import { TopBar } from "./components/TopBar";
import { CompressModal } from "./components/CompressModal";
import {
  buildPdfBytes,
  createImagePageRef,
  deletePagesByIds,
  insertPagesAt,
  loadPdfPages,
  nextId,
  reorderPages,
  replacePageAt,
  rotatePagesByIds,
  splitPdfByCutIndices,
} from "./lib/pdfEngine";
import {
  clearPdfRenderCache,
  compressPdfToTargetMb,
  loadPdfPagesFallback,
  rasterizePageForRedactionOrExport,
} from "./lib/pdfRender";
import type {
  ActiveLoanContext,
  ActiveTool,
  DocumentSnapshot,
  PageAnnotation,
  PageRef,
  SourceAsset,
} from "./types/pdf";

export function App() {
  const [sources, setSources] = useState<Map<string, SourceAsset>>(new Map());
  const [pages, setPages] = useState<PageRef[]>([]);
  const [cutAfterIndices, setCutAfterIndices] = useState<number[]>([]);
  const [undoStack, setUndoStack] = useState<DocumentSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<DocumentSnapshot[]>([]);

  const [documentName, setDocumentName] = useState("Untitled.pdf");
  const [documentPath, setDocumentPath] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [activeLoan, setActiveLoan] = useState<ActiveLoanContext | null>(null);

  // Navigation & zoom — ALWAYS defaults to Fit-Width + Single-Page Continuous Scroll
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomMode, setZoomMode] = useState<"fit-width" | "custom">("fit-width");
  const [customZoomScale, setCustomZoomScale] = useState(1);
  const [scrollToPageSignal, setScrollToPageSignal] = useState<{
    pageNumber: number;
    seq: number;
  } | null>(null);

  // Selection & UI panels
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const lastClickedIndexRef = useRef<number | null>(null);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [showAnnotateBar, setShowAnnotateBar] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveTool>("hand");
  const [flattenOnSave, setFlattenOnSave] = useState(false);

  // Saved local stamps & signatures
  const [stamps, setStamps] = useState<SavedStamp[]>([]);
  const [activeStampId, setActiveStampId] = useState<string | null>(null);

  // Modals & Drawers
  const [showStampModal, setShowStampModal] = useState(false);
  const [showCompressModal, setShowCompressModal] = useState(false);
  const [showScanCleanupModal, setShowScanCleanupModal] = useState(false);
  const [showAssembleModal, setShowAssembleModal] = useState(false);
  const [assembleInitialAsset, setAssembleInitialAsset] = useState<SourceAsset | null>(null);

  const [showEncompass, setShowEncompass] = useState(false);
  const [encompassTab, setEncompassTab] = useState<"browse" | "save" | "settings">("browse");
  const [encompassConnected, setEncompassConnected] = useState(false);
  const [pendingCompressedUploadBytes, setPendingCompressedUploadBytes] =
    useState<Uint8Array | null>(null);

  // Pending dropped files prompt when a doc is already open
  const [pendingDropAssets, setPendingDropAssets] = useState<SourceAsset[] | null>(null);

  // Auto-updater banner state
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const activeStamp = useMemo(
    () => stamps.find((s) => s.id === activeStampId) ?? stamps[0] ?? null,
    [stamps, activeStampId]
  );

  // Push snapshot before mutating pages/cuts
  const commitSnapshot = useCallback(
    (nextPages: PageRef[], nextCuts: number[] = cutAfterIndices) => {
      setUndoStack((prev) => [...prev.slice(-39), { pages, cutAfterIndices }]);
      setRedoStack([]);
      setPages(nextPages);
      setCutAfterIndices(nextCuts);
      setIsDirty(true);
    },
    [pages, cutAfterIndices]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { pages, cutAfterIndices }]);
      setPages(last.pages);
      setCutAfterIndices(last.cutAfterIndices);
      setIsDirty(true);
      return prev.slice(0, -1);
    });
  }, [pages, cutAfterIndices]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, { pages, cutAfterIndices }]);
      setPages(next.pages);
      setCutAfterIndices(next.cutAfterIndices);
      setIsDirty(true);
      return prev.slice(0, -1);
    });
  }, [pages, cutAfterIndices]);

  // Open a brand new PDF document (resets state and locks Fit-Width Continuous Scroll)
  const openPdfBytes = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      filePath: string | null,
      loanCtx: ActiveLoanContext | null = null
    ) => {
      try {
        clearPdfRenderCache();
        const srcId = nextId("src");
        const asset: SourceAsset = {
          id: srcId,
          kind: "pdf",
          name,
          bytes,
          mimeType: "application/pdf",
        };
        let loadedPages: PageRef[];
        try {
          loadedPages = await loadPdfPages(srcId, bytes);
        } catch {
          loadedPages = await loadPdfPagesFallback(srcId, bytes);
        }
        setSources(new Map([[srcId, asset]]));
        setPages(loadedPages);
        setCutAfterIndices([]);
        setUndoStack([]);
        setRedoStack([]);
        setSelectedPageIds(new Set());
        setDocumentName(name);
        setDocumentPath(filePath);
        setActiveLoan(loanCtx);
        setIsDirty(false);
        setCurrentPage(1);
        setZoomMode("fit-width");
        setCustomZoomScale(1);
        setScrollToPageSignal({ pageNumber: 1, seq: Date.now() });
        setShowThumbnails(loadedPages.length > 1);
      } catch (err) {
        notify(
          `Could not open PDF: ${err instanceof Error ? err.message : String(err)}`,
          true
        );
      }
    },
    [notify]
  );

  // Load saved stamps & Encompass connection status on mount, signal ready for OS open-file
  useEffect(() => {
    (async () => {
      if (!window.clearPdf) return;
      try {
        const [loadedStamps, encStatus] = await Promise.all([
          window.clearPdf.loadStamps(),
          window.clearPdf.encompass.getStatus(),
        ]);
        setStamps(loadedStamps);
        if (loadedStamps.length > 0) setActiveStampId(loadedStamps[0].id);
        setEncompassConnected(encStatus.configured);
      } catch {
        // Still allow PDFs to open even if local settings failed to load
      } finally {
        window.clearPdf.signalRendererReady();
      }
    })();
  }, []);

  // Listen for OS double-clicked PDFs
  useEffect(() => {
    if (!window.clearPdf) return;
    return window.clearPdf.onExternalFileOpen((file: OpenFileResult) => {
      openPdfBytes(file.bytes, file.name, file.path, null);
    });
  }, [openPdfBytes]);

  // Listen for auto-updater status updates
  useEffect(() => {
    if (!window.clearPdf?.updater) return;
    window.clearPdf.updater
      .getStatus()
      .then((s) => setUpdateStatus(s))
      .catch(() => {});
    return window.clearPdf.updater.onStatus((status) => {
      setUpdateStatus(status);
      if (status.state === "up-to-date" && status.message) {
        notify(status.message);
      } else if (status.state === "error" && status.message) {
        notify(status.message, true);
      }
    });
  }, [notify]);

  const buildCurrentPdfBytes = useCallback(
    async (overrideFlatten?: boolean) => {
      return await buildPdfBytes(sources, pages, {
        flatten: overrideFlatten ?? flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(sources, p, 2.0),
      });
    },
    [sources, pages, flattenOnSave]
  );

  const handleOpenDialog = useCallback(async () => {
    if (!window.clearPdf) return;
    const files = await window.clearPdf.openPdfDialog(false);
    if (files.length === 0) return;
    const f = files[0];
    await openPdfBytes(f.bytes, f.name, f.path, null);
  }, [openPdfBytes]);

  const handleSave = useCallback(async () => {
    if (!window.clearPdf || pages.length === 0) return;
    try {
      const bytes = await buildCurrentPdfBytes();
      const res = await window.clearPdf.savePdf(documentPath, bytes, documentName);
      if (res.ok && res.path) {
        setDocumentPath(res.path);
        if (res.name) setDocumentName(res.name);
        setIsDirty(false);
        notify(`Saved ${res.name || documentName}`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Save failed", true);
    }
  }, [pages.length, buildCurrentPdfBytes, documentPath, documentName, notify]);

  const handleSaveAs = useCallback(async () => {
    if (!window.clearPdf || pages.length === 0) return;
    try {
      const bytes = await buildCurrentPdfBytes();
      const res = await window.clearPdf.savePdfAs(bytes, documentName);
      if (res.ok && res.path) {
        setDocumentPath(res.path);
        if (res.name) setDocumentName(res.name);
        setIsDirty(false);
        notify(`Saved ${res.name || documentName}`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Save As failed", true);
    }
  }, [pages.length, buildCurrentPdfBytes, documentName, notify]);

  const handleEmail = useCallback(async () => {
    if (!window.clearPdf || pages.length === 0) return;
    try {
      const bytes = await buildCurrentPdfBytes();
      const res = await window.clearPdf.emailPdf(documentName, bytes);
      if (res.ok) {
        notify("Prepared PDF for email.");
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Email failed", true);
    }
  }, [pages.length, buildCurrentPdfBytes, documentName, notify]);

  // Helper to convert PageSourceFileResult or File into SourceAsset + PageRef[]
  const assetsToPages = useCallback(async (newAssets: SourceAsset[]): Promise<PageRef[]> => {
    const out: PageRef[] = [];
    for (const asset of newAssets) {
      if (asset.kind === "pdf") {
        const p = await loadPdfPages(asset.id, asset.bytes);
        out.push(...p);
      } else {
        out.push(createImagePageRef(asset.id));
      }
    }
    return out;
  }, []);

  const handleReplacePageAt = useCallback(
    async (pageIndex: number) => {
      if (!window.clearPdf || pages.length === 0) return;
      const files = await window.clearPdf.openPageSourceDialog(false);
      if (files.length === 0) return;
      const f = files[0];
      const srcAsset: SourceAsset = {
        id: nextId("src"),
        kind: f.kind,
        name: f.name,
        bytes: f.bytes,
        mimeType: f.mimeType,
      };
      const replacement = await assetsToPages([srcAsset]);
      if (replacement.length === 0) return;
      setSources((prev) => new Map(prev).set(srcAsset.id, srcAsset));
      const updated = replacePageAt(pages, pageIndex, replacement, f.kind === "image");
      commitSnapshot(updated);
      notify(`Replaced Page ${pageIndex + 1} with ${f.name}`);
    },
    [pages, assetsToPages, commitSnapshot, notify]
  );

  const handleInsertAfter = useCallback(
    async (afterIndex: number) => {
      if (!window.clearPdf) return;
      const files = await window.clearPdf.openPageSourceDialog(true);
      if (files.length === 0) return;
      const newAssets: SourceAsset[] = files.map((f) => ({
        id: nextId("src"),
        kind: f.kind,
        name: f.name,
        bytes: f.bytes,
        mimeType: f.mimeType,
      }));
      const inserted = await assetsToPages(newAssets);
      if (inserted.length === 0) return;
      setSources((prev) => {
        const next = new Map(prev);
        for (const a of newAssets) next.set(a.id, a);
        return next;
      });
      const updated = insertPagesAt(pages, afterIndex + 1, inserted);
      commitSnapshot(updated);
      notify(`Inserted ${inserted.length} page(s) after Page ${afterIndex + 1}`);
    },
    [pages, assetsToPages, commitSnapshot, notify]
  );

  const handleRotatePages = useCallback(
    (ids: Set<string>) => {
      if (ids.size === 0) return;
      commitSnapshot(rotatePagesByIds(pages, ids, 90));
    },
    [pages, commitSnapshot]
  );

  const handleDeletePages = useCallback(
    (ids: Set<string>) => {
      if (ids.size === 0) return;
      if (ids.size >= pages.length) {
        notify("Cannot delete every page in the document.", true);
        return;
      }
      const nextPages = deletePagesByIds(pages, ids);
      const nextCuts = cutAfterIndices.filter((i) => i < nextPages.length - 1);
      commitSnapshot(nextPages, nextCuts);
      setSelectedPageIds(new Set());
      notify(`Removed ${ids.size} page(s) (⌘Z to undo)`);
    },
    [pages, cutAfterIndices, commitSnapshot, notify]
  );

  const handleReorderPages = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitSnapshot(reorderPages(pages, fromIndex, toIndex));
    },
    [pages, commitSnapshot]
  );

  const handleToggleCut = useCallback((afterIndex: number) => {
    setCutAfterIndices((prev) =>
      prev.includes(afterIndex)
        ? prev.filter((x) => x !== afterIndex)
        : [...prev, afterIndex].sort((a, b) => a - b)
    );
  }, []);

  const handleSplitNow = useCallback(async () => {
    if (!window.clearPdf || cutAfterIndices.length === 0) return;
    try {
      const parts = await splitPdfByCutIndices(sources, pages, cutAfterIndices, documentName);
      const res = await window.clearPdf.saveMultiplePdfs(parts);
      if (res.ok) {
        notify(`Saved ${res.count} split PDFs.`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Split failed", true);
    }
  }, [sources, pages, cutAfterIndices, documentName, notify]);

  const handleExtractSelected = useCallback(async () => {
    if (!window.clearPdf || selectedPageIds.size === 0) return;
    try {
      const subset = pages.filter((p) => selectedPageIds.has(p.id));
      const bytes = await buildPdfBytes(sources, subset, {
        flatten: flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(sources, p, 2.0),
      });
      const stem = documentName.replace(/\.pdf$/i, "") || "document";
      const res = await window.clearPdf.savePdfAs(bytes, `${stem}-extracted.pdf`);
      if (res.ok) {
        notify(`Extracted ${subset.length} page(s) to ${res.name}`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Extract failed", true);
    }
  }, [selectedPageIds, pages, sources, flattenOnSave, documentName, notify]);

  // Menu commands from Electron native menu
  useEffect(() => {
    if (!window.clearPdf) return;
    return window.clearPdf.onMenuCommand((cmd) => {
      switch (cmd) {
        case "open":
          handleOpenDialog();
          break;
        case "save":
          handleSave();
          break;
        case "save-as":
          handleSaveAs();
          break;
        case "save-encompass":
          setEncompassTab("save");
          setShowEncompass(true);
          break;
        case "toggle-encompass":
          setEncompassTab("browse");
          setShowEncompass((v) => !v);
          break;
        case "encompass-settings":
          setEncompassTab("settings");
          setShowEncompass(true);
          break;
        case "email":
          handleEmail();
          break;
        case "undo":
          handleUndo();
          break;
        case "redo":
          handleRedo();
          break;
        case "fit-width":
          setZoomMode("fit-width");
          setCustomZoomScale(1);
          break;
        case "zoom-in":
          setZoomMode("custom");
          setCustomZoomScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))));
          break;
        case "zoom-out":
          setZoomMode("custom");
          setCustomZoomScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))));
          break;
        case "toggle-thumbnails":
          setShowThumbnails((v) => !v);
          break;
        case "replace-page":
          if (pages.length > 0) handleReplacePageAt(currentPage - 1);
          break;
        case "insert-pages":
          if (pages.length > 0) handleInsertAfter(currentPage - 1);
          break;
        case "open-assemble":
          if (pages.length > 0) setShowAssembleModal(true);
          break;
        case "open-scan-cleanup":
          if (pages.length > 0) setShowScanCleanupModal(true);
          break;
        case "open-compress":
          if (pages.length > 0) setShowCompressModal(true);
          break;
        case "open-stamps":
          setShowStampModal(true);
          break;
      }
    });
  }, [
    handleOpenDialog,
    handleSave,
    handleSaveAs,
    handleEmail,
    handleUndo,
    handleRedo,
    pages.length,
    currentPage,
    handleReplacePageAt,
    handleInsertAfter,
  ]);

  // Thumbnail multi-select
  const handleSelectThumbnail = useCallback(
    (index: number, e: React.MouseEvent) => {
      const page = pages[index];
      if (!page) return;
      setScrollToPageSignal({ pageNumber: index + 1, seq: Date.now() });

      if (e.shiftKey && lastClickedIndexRef.current !== null) {
        const start = Math.min(lastClickedIndexRef.current, index);
        const end = Math.max(lastClickedIndexRef.current, index);
        const next = new Set(selectedPageIds);
        for (let i = start; i <= end; i++) {
          next.add(pages[i].id);
        }
        setSelectedPageIds(next);
      } else if (e.metaKey || e.ctrlKey) {
        const next = new Set(selectedPageIds);
        if (next.has(page.id)) next.delete(page.id);
        else next.add(page.id);
        setSelectedPageIds(next);
        lastClickedIndexRef.current = index;
      } else {
        setSelectedPageIds(new Set([page.id]));
        lastClickedIndexRef.current = index;
      }
    },
    [pages, selectedPageIds]
  );

  // Annotation mutations
  const handleAddAnnotation = useCallback(
    (pageId: string, ann: PageAnnotation) => {
      const nextPages = pages.map((p) =>
        p.id === pageId ? { ...p, annotations: [...p.annotations, ann] } : p
      );
      commitSnapshot(nextPages);
    },
    [pages, commitSnapshot]
  );

  const handleUpdateAnnotation = useCallback(
    (pageId: string, annId: string, patch: Partial<PageAnnotation>) => {
      // Live update without flooding undo stack for every drag pixel
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                annotations: p.annotations.map((a) => (a.id === annId ? { ...a, ...patch } : a)),
              }
            : p
        )
      );
      setIsDirty(true);
    },
    []
  );

  const handleDeleteAnnotation = useCallback(
    (pageId: string, annId: string) => {
      const nextPages = pages.map((p) =>
        p.id === pageId
          ? { ...p, annotations: p.annotations.filter((a) => a.id !== annId) }
          : p
      );
      commitSnapshot(nextPages);
    },
    [pages, commitSnapshot]
  );

  // Drag & drop PDF/Image handling
  const handleDroppedFiles = useCallback(
    async (fileList: FileList) => {
      const newAssets: SourceAsset[] = [];
      for (const file of Array.from(fileList)) {
        const lower = file.name.toLowerCase();
        const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
        const isImg =
          lower.endsWith(".png") ||
          lower.endsWith(".jpg") ||
          lower.endsWith(".jpeg") ||
          lower.endsWith(".webp") ||
          file.type.startsWith("image/");
        if (!isPdf && !isImg) continue;
        const buf = new Uint8Array(await file.arrayBuffer());
        newAssets.push({
          id: nextId("src"),
          kind: isPdf ? "pdf" : "image",
          name: file.name,
          bytes: buf,
          mimeType: isPdf
            ? "application/pdf"
            : file.type || (lower.endsWith(".png") ? "image/png" : "image/jpeg"),
        });
      }
      if (newAssets.length === 0) return;

      if (pages.length === 0) {
        if (newAssets.length === 1 && newAssets[0].kind === "pdf") {
          await openPdfBytes(newAssets[0].bytes, newAssets[0].name, null, null);
        } else {
          const allPages = await assetsToPages(newAssets);
          const map = new Map<string, SourceAsset>();
          for (const a of newAssets) map.set(a.id, a);
          setSources(map);
          setPages(allPages);
          setDocumentName(newAssets[0].name.replace(/\.[^.]+$/, "") + ".pdf");
          setDocumentPath(null);
          setIsDirty(true);
          setZoomMode("fit-width");
        }
      } else {
        setPendingDropAssets(newAssets);
      }
    },
    [pages.length, openPdfBytes, assetsToPages]
  );

  const resolvePendingDrop = async (
    mode: "open" | "replace" | "insert-after" | "append" | "cancel"
  ) => {
    const dropped = pendingDropAssets;
    setPendingDropAssets(null);
    if (!dropped || mode === "cancel") return;

    if (mode === "open") {
      if (dropped[0].kind === "pdf") {
        await openPdfBytes(dropped[0].bytes, dropped[0].name, null, null);
      }
      return;
    }

    const addedPages = await assetsToPages(dropped);
    setSources((prev) => {
      const next = new Map(prev);
      for (const a of dropped) next.set(a.id, a);
      return next;
    });

    if (mode === "replace") {
      const idx = Math.max(0, currentPage - 1);
      commitSnapshot(replacePageAt(pages, idx, addedPages, dropped[0].kind === "image"));
      notify(`Replaced Page ${currentPage}`);
    } else if (mode === "insert-after") {
      commitSnapshot(insertPagesAt(pages, currentPage, addedPages));
      notify(`Inserted ${addedPages.length} page(s) after Page ${currentPage}`);
    } else {
      commitSnapshot(insertPagesAt(pages, pages.length, addedPages));
      notify(`Appended ${addedPages.length} page(s) to end`);
    }
  };

  const applyCompressedBytes = useCallback(
    async (bytes: Uint8Array) => {
      clearPdfRenderCache();
      const srcId = nextId("src");
      const asset: SourceAsset = {
        id: srcId,
        kind: "pdf",
        name: documentName,
        bytes,
        mimeType: "application/pdf",
      };
      const loaded = await loadPdfPages(srcId, bytes);
      setSources(new Map([[srcId, asset]]));
      commitSnapshot(loaded, []);
      notify(`Applied compressed PDF (${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
    },
    [documentName, commitSnapshot, notify]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <TopBar
        hasDocument={pages.length > 0}
        documentName={documentName}
        isDirty={isDirty}
        currentPage={currentPage}
        totalPages={pages.length}
        zoomMode={zoomMode}
        zoomPercent={customZoomScale * 100}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        showThumbnails={showThumbnails}
        showAnnotateBar={showAnnotateBar}
        showEncompass={showEncompass}
        encompassConnected={encompassConnected}
        activeLoan={activeLoan}
        onOpen={handleOpenDialog}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onJumpToPage={(n) => setScrollToPageSignal({ pageNumber: n, seq: Date.now() })}
        onFitWidth={() => {
          setZoomMode("fit-width");
          setCustomZoomScale(1);
        }}
        onZoomIn={() => {
          setZoomMode("custom");
          setCustomZoomScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))));
        }}
        onZoomOut={() => {
          setZoomMode("custom");
          setCustomZoomScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))));
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleThumbnails={() => setShowThumbnails((v) => !v)}
        onToggleAnnotateBar={() => setShowAnnotateBar((v) => !v)}
        onOpenScanCleanup={() => setShowScanCleanupModal(true)}
        onOpenCompress={() => setShowCompressModal(true)}
        onOpenAssemble={() => {
          setAssembleInitialAsset(null);
          setShowAssembleModal(true);
        }}
        onToggleEncompass={() => {
          setEncompassTab("browse");
          setPendingCompressedUploadBytes(null);
          setShowEncompass((v) => !v);
        }}
        onOpenSaveEncompass={() => {
          setEncompassTab("save");
          setPendingCompressedUploadBytes(null);
          setShowEncompass(true);
        }}
        onEmail={handleEmail}
      />

      {/* Auto-update banner */}
      {updateStatus &&
        (updateStatus.state === "available" ||
          updateStatus.state === "downloading" ||
          updateStatus.state === "downloaded") &&
        updateStatus.version !== dismissedUpdateVersion && (
          <div className="shrink-0 bg-emerald-950/90 border-b border-emerald-700/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3 text-emerald-100">
              {updateStatus.state === "available" && (
                <span>
                  <strong className="font-semibold">Egan PDF v{updateStatus.version}</strong> is available.
                </span>
              )}
              {updateStatus.state === "downloading" && (
                <div className="flex items-center gap-2.5">
                  <span>
                    Downloading Egan PDF v{updateStatus.version}… {updateStatus.percent ?? 0}%
                  </span>
                  <div className="w-28 h-1.5 bg-emerald-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{ width: `${updateStatus.percent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
              {updateStatus.state === "downloaded" && (
                <span>
                  <strong className="font-semibold">Egan PDF v{updateStatus.version}</strong> is ready to install.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {updateStatus.state === "available" && (
                <button
                  onClick={() => window.clearPdf?.updater.downloadUpdate()}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
                >
                  {updateStatus.manualOnly ? "Download Installer (.dmg)" : "Download Update"}
                </button>
              )}
              {updateStatus.state === "downloaded" && (
                <button
                  onClick={() => window.clearPdf?.updater.installUpdate()}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
                >
                  Restart &amp; Install
                </button>
              )}
              {updateStatus.state !== "downloading" && (
                <button
                  onClick={() => setDismissedUpdateVersion(updateStatus.version ?? "dismissed")}
                  className="px-2 py-1 rounded-lg text-emerald-300/80 hover:text-emerald-100 cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

      {/* Dropped file choice bar */}
      {pendingDropAssets && (
        <div className="shrink-0 bg-sky-950/90 border-b border-sky-700/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-sky-100">
            Dropped <strong className="font-semibold">{pendingDropAssets[0].name}</strong>
            {pendingDropAssets.length > 1 ? ` (+${pendingDropAssets.length - 1} more)` : ""}:
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => resolvePendingDrop("replace")}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium cursor-pointer"
            >
              Replace Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDrop("insert-after")}
              className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer"
            >
              Insert After Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDrop("append")}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
            >
              Append to End
            </button>
            <button
              onClick={() => resolvePendingDrop("open")}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
            >
              Open as New
            </button>
            <button
              onClick={() => resolvePendingDrop("cancel")}
              className="px-2.5 py-1 rounded-lg text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {pages.length > 0 && showThumbnails && (
          <ThumbnailRail
            pages={pages}
            sources={sources}
            currentPageIndex={currentPage - 1}
            selectedPageIds={selectedPageIds}
            cutAfterIndices={cutAfterIndices}
            onSelectPage={handleSelectThumbnail}
            onReplacePage={handleReplacePageAt}
            onInsertAfter={handleInsertAfter}
            onRotatePages={handleRotatePages}
            onDeletePages={handleDeletePages}
            onReorderPages={handleReorderPages}
            onToggleCut={handleToggleCut}
            onSplitNow={handleSplitNow}
            onExtractSelected={handleExtractSelected}
          />
        )}

        <ContinuousViewer
          pages={pages}
          sources={sources}
          zoomMode={zoomMode}
          customZoomScale={customZoomScale}
          currentPageNumber={currentPage}
          showAnnotateBar={showAnnotateBar}
          activeTool={activeTool}
          activeStamp={activeStamp}
          flattenOnSave={flattenOnSave}
          onSetActiveTool={setActiveTool}
          onToggleFlattenOnSave={() => setFlattenOnSave((v) => !v)}
          onOpenStampModal={() => setShowStampModal(true)}
          onCurrentPageChange={setCurrentPage}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onOpenFile={handleOpenDialog}
          onOpenEncompass={() => {
            setEncompassTab("browse");
            setShowEncompass(true);
          }}
          onDroppedFiles={handleDroppedFiles}
          scrollToPageSignal={scrollToPageSignal}
        />

        {showEncompass && (
          <EncompassDrawer
            initialTab={encompassTab}
            hasOpenDocument={pages.length > 0}
            documentName={documentName}
            activeLoan={activeLoan}
            pendingCompressedUploadBytes={pendingCompressedUploadBytes}
            onStatusChange={setEncompassConnected}
            onOpenAttachment={async (bytes, filename, loanCtx) => {
              await openPdfBytes(bytes, filename, null, loanCtx);
              notify(`Opened ${filename} from Encompass`);
            }}
            onAssembleAttachment={(bytes, filename) => {
              setAssembleInitialAsset({
                id: nextId("src"),
                kind: "pdf",
                name: filename,
                bytes,
                mimeType: "application/pdf",
              });
              setShowAssembleModal(true);
            }}
            onBuildUploadBytes={async (compressUnder10) => {
              if (!compressUnder10) {
                return await buildCurrentPdfBytes();
              }
              const res = await compressPdfToTargetMb(sources, pages, 10, {
                grayscale: false,
                flatten: true,
              });
              return res.bytes;
            }}
            onClose={() => {
              setShowEncompass(false);
              setPendingCompressedUploadBytes(null);
            }}
          />
        )}
      </div>

      {/* Modals */}
      {showStampModal && (
        <StampModal
          stamps={stamps}
          activeStampId={activeStampId}
          onSelectStamp={(s) => {
            setActiveStampId(s.id);
            setActiveTool("stamp");
            setShowAnnotateBar(true);
          }}
          onSaveStamps={async (next) => {
            setStamps(next);
            await window.clearPdf?.saveStamps(next);
          }}
          onClose={() => setShowStampModal(false)}
        />
      )}

      {showCompressModal && (
        <CompressModal
          sources={sources}
          pages={pages}
          documentName={documentName}
          activeLoan={activeLoan}
          onApplyCompressedBytes={applyCompressedBytes}
          onSaveCompressedToEncompass={(bytes) => {
            setPendingCompressedUploadBytes(bytes);
            setEncompassTab("save");
            setShowEncompass(true);
          }}
          onClose={() => setShowCompressModal(false)}
        />
      )}

      {showScanCleanupModal && (
        <ScanCleanupModal
          sources={sources}
          pages={pages}
          selectedPageIds={selectedPageIds}
          onDeleteBlankPages={handleDeletePages}
          onApplyCleanedPages={(updated) => {
            commitSnapshot(updated);
            notify("Cleaned scan pages (⌘Z to undo)");
          }}
          onClose={() => setShowScanCleanupModal(false)}
        />
      )}

      {showAssembleModal && (
        <SideBySideModal
          currentPageNumber={currentPage}
          initialAsset={assembleInitialAsset}
          onInsertPages={(newAssets, newPages, mode) => {
            setSources((prev) => {
              const next = new Map(prev);
              for (const a of newAssets) next.set(a.id, a);
              return next;
            });
            if (mode === "replace-current") {
              commitSnapshot(replacePageAt(pages, currentPage - 1, newPages, false));
              notify(`Replaced Page ${currentPage}`);
            } else if (mode === "after-current") {
              commitSnapshot(insertPagesAt(pages, currentPage, newPages));
              notify(`Inserted ${newPages.length} page(s) after Page ${currentPage}`);
            } else {
              commitSnapshot(insertPagesAt(pages, pages.length, newPages));
              notify(`Appended ${newPages.length} page(s) to end`);
            }
          }}
          onPickFromEncompass={() => {
            setEncompassTab("browse");
            setShowEncompass(true);
          }}
          onClose={() => setShowAssembleModal(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl shadow-2xl border text-xs font-medium ${
            toast.isError
              ? "bg-rose-950/95 border-rose-500/50 text-rose-200"
              : "bg-slate-900/95 border-slate-700 text-slate-100"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
