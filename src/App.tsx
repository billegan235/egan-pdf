import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  AiActionCall,
  AiAuditResult,
  AiCommandMessage,
  AiDocumentContext,
  AiStatus,
  EncompassLoanSummary,
  OpenFileResult,
  OutlookAttachmentItem,
  OutlookStatus,
  PageSourceFileResult,
  PrintDuplexMode,
  PrintWindowOptions,
  RecentFileEntry,
  SavedStamp,
  UpdateStatus,
} from "../electron/types";
import { shouldAttachDocumentBytes } from "../electron/aiTools";
import { AiCommandBar, type AiBarFeedEntry } from "./components/AiCommandBar";
import { AiSettingsModal } from "./components/AiSettingsModal";
import { ContinuousViewer } from "./components/ContinuousViewer";
import {
  type ClipboardSnapshotPayload,
  type CopiedAnnotationEntry,
  cloneAnnotationForPaste,
  getClipboardFingerprint,
  resolveExternalClipboardAction,
  shouldPasteInternalAnnotation,
} from "./lib/clipboardHelper";
import { EmailDraftModal, type EmailDraftInitialValues } from "./components/EmailDraftModal";
import { EncompassDrawer } from "./components/EncompassDrawer";
import { OutlookDrawer } from "./components/OutlookDrawer";
import { PageGridView } from "./components/PageGridView";
import { PrintModal } from "./components/PrintModal";
import { SavePagesModal } from "./components/SavePagesModal";
import { SaveToEfolderModal } from "./components/SaveToEfolderModal";
import { ScanCleanupModal } from "./components/ScanCleanupModal";
import { SideBySideModal } from "./components/SideBySideModal";
import { SignatureAuditPanel } from "./components/SignatureAuditPanel";
import { StampModal } from "./components/StampModal";
import { TabBar } from "./components/TabBar";
import { ThumbnailRail } from "./components/ThumbnailRail";
import { TopBar } from "./components/TopBar";
import { CompressModal } from "./components/CompressModal";
import { PdfQuarantineOverlay, PdfSafetyBanner } from "./components/PdfSafetyBanner";
import { PdfSafetyModal } from "./components/PdfSafetyModal";
import { LiveAudioEngine } from "./lib/liveAudioEngine";
import { formatPrintJobTitle } from "./lib/printHelper";
import {
  buildSuggestedPagesFilename,
  selectPagesByOneBasedNumbers,
} from "./lib/savePagesHelper";
import { classifyLinkDestination, type PdfPageLink } from "./lib/pdfLinks";
import {
  createDisarmedReport,
  mergeSecurityReports,
  scanPdfSecurity,
  type OpenProvenance,
  type PdfSecurityReport,
} from "./lib/pdfSecurityScanner";
import {
  addTrustedEntry,
  loadSafetySettings,
  matchTrustedSender,
  saveSafetySettings,
  type PdfSafetySettings,
} from "./lib/trustedSendersStore";
import { clampZoomScale, computeStepZoomScale } from "./lib/zoomMath";
import {
  cloneTabPagesForInsert,
  closeTabAt,
  createDocumentTab,
  cycleActiveTab,
  findTabByFilePath,
  reorderTabs,
  upsertOpenedTab,
} from "./lib/tabManager";
import {
  buildPdfBytes,
  createImagePageRef,
  deletePagesByIds,
  formatInterPageGapLabel,
  insertPagesAt,
  loadPdfPages,
  movePagesToGap,
  movePagesToPosition,
  nextId,
  replacePageAt,
  rotatePagesByIds,
  splitPdfByCutIndices,
} from "./lib/pdfEngine";
import {
  clearPdfRenderCache,
  compressPdfToTargetMb,
  disarmPdfToSafeBytes,
  extractDocumentTextForAi,
  loadPdfPagesFallback,
  rasterizePageForRedactionOrExport,
  renderPagesForPrint,
  type RenderedPrintPage,
} from "./lib/pdfRender";
import type {
  ActiveLoanContext,
  ActiveTool,
  DocumentSnapshot,
  DocumentTab,
  PageAnnotation,
  PageRef,
  SourceAsset,
} from "./types/pdf";

const EMPTY_SOURCES = new Map<string, SourceAsset>();
const EMPTY_PAGES: PageRef[] = [];
const EMPTY_CUTS: number[] = [];
const EMPTY_SNAPSHOTS: DocumentSnapshot[] = [];
const EMPTY_SELECTED_IDS = new Set<string>();

export function App() {
  const [tabs, setTabs] = useState<DocumentTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const tabsRef = useRef<DocumentTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string | null>(activeTabId);
  activeTabIdRef.current = activeTabId;

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  const sources = activeTab?.sources ?? EMPTY_SOURCES;
  const pages = activeTab?.pages ?? EMPTY_PAGES;
  const cutAfterIndices = activeTab?.cutAfterIndices ?? EMPTY_CUTS;
  const undoStack = activeTab?.undoStack ?? EMPTY_SNAPSHOTS;
  const redoStack = activeTab?.redoStack ?? EMPTY_SNAPSHOTS;
  const documentName = activeTab?.documentName ?? "Untitled.pdf";
  const isDirty = activeTab?.isDirty ?? false;
  const activeLoan = activeTab?.activeLoan ?? null;
  const currentPage = activeTab?.currentPage ?? 1;
  const zoomMode = activeTab?.zoomMode ?? "fit-width";
  const customZoomScale = activeTab?.customZoomScale ?? 1;
  const selectedPageIds = activeTab?.selectedPageIds ?? EMPTY_SELECTED_IDS;
  const showThumbnails = activeTab?.showThumbnails ?? false;

  const [scrollToPageSignal, setScrollToPageSignal] = useState<{
    pageNumber: number;
    seq: number;
  } | null>(null);

  // Shared workspace UI tools & modals
  const lastClickedIndexRef = useRef<number | null>(null);
  const [showAnnotateBar, setShowAnnotateBar] = useState(true);
  const [showPageGrid, setShowPageGrid] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveTool>("select");
  const [flattenOnSave, setFlattenOnSave] = useState(false);

  // Saved local stamps & signatures + recent files
  const [stamps, setStamps] = useState<SavedStamp[]>([]);
  const [activeStampId, setActiveStampId] = useState<string | null>(null);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([]);

  // Modals & Drawers
  const [showStampModal, setShowStampModal] = useState(false);
  const [showCompressModal, setShowCompressModal] = useState(false);
  const [showScanCleanupModal, setShowScanCleanupModal] = useState(false);
  const [showAssembleModal, setShowAssembleModal] = useState(false);
  const [assembleInitialAsset, setAssembleInitialAsset] = useState<SourceAsset | null>(null);
  const [assembleInitialTab, setAssembleInitialTab] = useState<DocumentTab | null>(null);

  const [showEncompass, setShowEncompass] = useState(false);
  const [encompassTab, setEncompassTab] = useState<"browse" | "save" | "settings">("browse");
  const [encompassConnected, setEncompassConnected] = useState(false);
  const [showOutlookDrawer, setShowOutlookDrawer] = useState(false);
  const [outlookStatus, setOutlookStatus] = useState<OutlookStatus>({
    connected: false,
    tenantId: "",
    clientId: "",
    usingCustomApp: false,
  });
  const [showEmailDraftModal, setShowEmailDraftModal] = useState(false);
  const [emailDraftInitial, setEmailDraftInitial] = useState<EmailDraftInitialValues | null>(null);
  const [showSaveToEfolderModal, setShowSaveToEfolderModal] = useState(false);
  const [showSavePagesModal, setShowSavePagesModal] = useState(false);
  const [isSavingPages, setIsSavingPages] = useState(false);
  const [savePagesError, setSavePagesError] = useState<string | null>(null);
  const [pendingUploadName, setPendingUploadName] = useState<string | null>(null);
  const [lastEncompassLoan, setLastEncompassLoan] = useState<EncompassLoanSummary | null>(null);
  const [pendingCompressedUploadBytes, setPendingCompressedUploadBytes] =
    useState<Uint8Array | null>(null);

  // Pending drop choices (external OS files or dragged tab into active workspace)
  const [pendingDropAssets, setPendingDropAssets] = useState<SourceAsset[] | null>(null);
  const [pendingDropTab, setPendingDropTab] = useState<DocumentTab | null>(null);

  // Auto-updater banner state
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);

  // Smart AI Mode state
  const [aiStatus, setAiStatus] = useState<AiStatus>({
    configured: false,
    settings: { searchFolders: [], enableWebSearch: false, voiceName: "Aoede" },
    model: "gemini-4-hydrogen",
    liveModel: "gemini-4-live",
  });
  const [showAiBar, setShowAiBar] = useState(false);
  const [showAiSettingsModal, setShowAiSettingsModal] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiEntries, setAiEntries] = useState<AiBarFeedEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    tabId: string;
    data: AiAuditResult;
  } | null>(null);
  const [liveStatus, setLiveStatus] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [liveInputCaption, setLiveInputCaption] = useState("");
  const [liveOutputCaption, setLiveOutputCaption] = useState("");
  const liveAudioRef = useRef<LiveAudioEngine | null>(null);
  const liveStatusRef = useRef(liveStatus);
  liveStatusRef.current = liveStatus;
  const liveTogglingRef = useRef(false);
  const [effectiveFitScale, setEffectiveFitScale] = useState(1);
  const effectiveFitScaleRef = useRef(1);
  effectiveFitScaleRef.current = effectiveFitScale;

  // Print state
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printBusyLabel, setPrintBusyLabel] = useState("");
  const [printError, setPrintError] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [printJob, setPrintJob] = useState<{
    title: string;
    pages: RenderedPrintPage[];
    options?: PrintWindowOptions;
  } | null>(null);
  const printingRef = useRef(false);
  const [isSendingESign, setIsSendingESign] = useState(false);
  const sendingESignRef = useRef(false);

  // PDF Safety Shield & Trusted Sender verification state
  const [safetySettings, setSafetySettings] = useState<PdfSafetySettings>(() =>
    loadSafetySettings()
  );
  const safetySettingsRef = useRef(safetySettings);
  safetySettingsRef.current = safetySettings;
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [isDisarming, setIsDisarming] = useState(false);
  const disarmingRef = useRef(false);
  const [disarmProgress, setDisarmProgress] = useState<{ done: number; total: number } | null>(
    null
  );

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

  const updateTabById = useCallback(
    (tabId: string, updater: (tab: DocumentTab) => DocumentTab) => {
      const next = tabsRef.current.map((t) => (t.id === tabId ? updater(t) : t));
      tabsRef.current = next;
      setTabs(next);
    },
    []
  );

  const updateActiveTab = useCallback(
    (updater: (tab: DocumentTab) => DocumentTab) => {
      const targetId = activeTabIdRef.current;
      if (!targetId) return;
      updateTabById(targetId, updater);
    },
    [updateTabById]
  );

  const handleFitWidth = useCallback(() => {
    updateActiveTab((tab) => ({ ...tab, zoomMode: "fit-width", customZoomScale: 1 }));
  }, [updateActiveTab]);

  const handleZoomIn = useCallback(() => {
    updateActiveTab((tab) => {
      const baseScale =
        tab.zoomMode === "custom" ? tab.customZoomScale : effectiveFitScaleRef.current;
      return {
        ...tab,
        zoomMode: "custom",
        customZoomScale: computeStepZoomScale(baseScale, "in"),
      };
    });
  }, [updateActiveTab]);

  const handleZoomOut = useCallback(() => {
    updateActiveTab((tab) => {
      const baseScale =
        tab.zoomMode === "custom" ? tab.customZoomScale : effectiveFitScaleRef.current;
      return {
        ...tab,
        zoomMode: "custom",
        customZoomScale: computeStepZoomScale(baseScale, "out"),
      };
    });
  }, [updateActiveTab]);

  const handleSetCustomZoom = useCallback(
    (nextScale: number) => {
      updateActiveTab((tab) => ({
        ...tab,
        zoomMode: "custom",
        customZoomScale: clampZoomScale(nextScale),
      }));
    },
    [updateActiveTab]
  );

  useEffect(() => {
    document.title = activeTab
      ? `${activeTab.isDirty ? "• " : ""}${activeTab.documentName} — Egan PDF`
      : "Egan PDF";
  }, [activeTab]);

  // Push snapshot before mutating pages/cuts on the active tab
  const commitSnapshot = useCallback(
    (
      nextPages: PageRef[],
      nextCuts?: number[],
      extraSources?: SourceAsset[],
      extra?: Partial<Pick<DocumentTab, "selectedPageIds" | "showThumbnails" | "currentPage">>
    ) => {
      updateActiveTab((tab) => {
        const nextSources = extraSources?.length
          ? (() => {
              const copy = new Map(tab.sources);
              for (const s of extraSources) copy.set(s.id, s);
              return copy;
            })()
          : tab.sources;
        const resolvedCuts = nextCuts ?? tab.cutAfterIndices;
        return {
          ...tab,
          sources: nextSources,
          undoStack: [
            ...tab.undoStack.slice(-39),
            { pages: tab.pages, cutAfterIndices: tab.cutAfterIndices },
          ],
          redoStack: [],
          pages: nextPages,
          cutAfterIndices: resolvedCuts,
          isDirty: true,
          ...(extra ?? {}),
        };
      });
    },
    [updateActiveTab]
  );

  const handleUndo = useCallback(() => {
    updateActiveTab((tab) => {
      if (tab.undoStack.length === 0) return tab;
      const last = tab.undoStack[tab.undoStack.length - 1];
      return {
        ...tab,
        redoStack: [...tab.redoStack, { pages: tab.pages, cutAfterIndices: tab.cutAfterIndices }],
        pages: last.pages,
        cutAfterIndices: last.cutAfterIndices,
        isDirty: true,
        undoStack: tab.undoStack.slice(0, -1),
      };
    });
  }, [updateActiveTab]);

  const handleRedo = useCallback(() => {
    updateActiveTab((tab) => {
      if (tab.redoStack.length === 0) return tab;
      const next = tab.redoStack[tab.redoStack.length - 1];
      return {
        ...tab,
        undoStack: [...tab.undoStack, { pages: tab.pages, cutAfterIndices: tab.cutAfterIndices }],
        pages: next.pages,
        cutAfterIndices: next.cutAfterIndices,
        isDirty: true,
        redoStack: tab.redoStack.slice(0, -1),
      };
    });
  }, [updateActiveTab]);

  const handleSelectTab = useCallback((id: string) => {
    const target = tabsRef.current.find((t) => t.id === id);
    if (!target) return;
    lastClickedIndexRef.current = null;
    setPendingDropAssets(null);
    setPendingDropTab(null);
    activeTabIdRef.current = id;
    setActiveTabId(id);
    const jumpPage = Math.max(1, Math.min(target.currentPage, target.pages.length || 1));
    window.setTimeout(() => {
      setScrollToPageSignal({ pageNumber: jumpPage, seq: Date.now() });
    }, 30);
  }, []);

  const closeTabDirect = useCallback((tabId: string) => {
    const res = closeTabAt(tabsRef.current, activeTabIdRef.current, tabId);
    if (!res.closedTab) return;
    for (const srcId of res.closedTab.sources.keys()) {
      clearPdfRenderCache(srcId);
    }
    tabsRef.current = res.tabs;
    activeTabIdRef.current = res.activeTabId;
    setTabs(res.tabs);
    setActiveTabId(res.activeTabId);
    setPendingDropAssets(null);
    setPendingDropTab(null);
    setAuditResult((prev) => (prev && prev.tabId === tabId ? null : prev));
    lastClickedIndexRef.current = null;
    if (res.activeTabId) {
      const nextActive = res.tabs.find((t) => t.id === res.activeTabId);
      if (nextActive) {
        const jumpPage = Math.max(1, Math.min(nextActive.currentPage, nextActive.pages.length || 1));
        window.setTimeout(() => {
          setScrollToPageSignal({ pageNumber: jumpPage, seq: Date.now() });
        }, 30);
      }
    } else {
      setShowPageGrid(false);
    }
  }, []);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (!target) return;
      if (target.isDirty) {
        const ok = window.confirm(
          `"${target.documentName}" has unsaved changes. Close this tab without saving?`
        );
        if (!ok) return;
      }
      closeTabDirect(tabId);
    },
    [closeTabDirect]
  );

  const updateSafetySettings = useCallback((next: PdfSafetySettings) => {
    safetySettingsRef.current = next;
    setSafetySettings(next);
    saveSafetySettings(next);
  }, []);

  const activeTrustedMatch = useMemo(
    () => matchTrustedSender(safetySettings, activeTab?.securityReport?.provenance?.senderEmail),
    [safetySettings, activeTab?.securityReport?.provenance?.senderEmail]
  );

  const isActiveTabQuarantined = Boolean(
    activeTab?.securityReport &&
      (activeTab.securityReport.hasInvalidHeader ||
        (safetySettings.verificationEnabled &&
          safetySettings.quarantineHighRisk &&
          activeTab.securityReport.riskLevel === "high" &&
          !activeTrustedMatch.trusted &&
          !activeTab.securityApproved))
  );

  const topBarSafetyState: "off" | "safe" | "disarmed" | "trusted" | "caution" | "high" =
    useMemo(() => {
      if (!safetySettings.verificationEnabled) return "off";
      const report = activeTab?.securityReport;
      if (!report) return "safe";
      if (report.disarmed) return "disarmed";
      if (activeTrustedMatch.trusted) return "trusted";
      return report.riskLevel;
    }, [safetySettings.verificationEnabled, activeTab?.securityReport, activeTrustedMatch.trusted]);

  // Open a PDF as a new tab (or switch to it if that exact path is already open)
  const openPdfBytes = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      filePath: string | null,
      loanCtx: ActiveLoanContext | null = null,
      provenance: OpenProvenance = { sourceLabel: "Local File" }
    ) => {
      try {
        const existing = findTabByFilePath(tabsRef.current, filePath);
        if (existing) {
          handleSelectTab(existing.id);
          notify(`Switched to ${existing.documentName}`);
          return;
        }

        const securityReport = scanPdfSecurity(bytes, name, provenance);
        if (securityReport.hasInvalidHeader) {
          const srcId = nextId("src");
          const blockedAsset: SourceAsset = {
            id: srcId,
            kind: "pdf",
            name,
            bytes,
            mimeType: "application/pdf",
          };
          const blockedTab = createDocumentTab({
            id: nextId("tab"),
            sources: new Map([[srcId, blockedAsset]]),
            pages: [],
            documentName: name,
            documentPath: null,
            activeLoan: loanCtx,
            securityReport,
            securityApproved: false,
            securityBannerDismissed: false,
          });
          const nextState = upsertOpenedTab(tabsRef.current, blockedTab);
          tabsRef.current = nextState.tabs;
          activeTabIdRef.current = nextState.activeTabId;
          setTabs(nextState.tabs);
          setActiveTabId(nextState.activeTabId);
          lastClickedIndexRef.current = null;
          setPendingDropAssets(null);
          setPendingDropTab(null);
          notify(
            securityReport.findings[0]?.detail || `Blocked "${name}": not a valid PDF file.`,
            true
          );
          return;
        }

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
        const newTab = createDocumentTab({
          id: nextId("tab"),
          sources: new Map([[srcId, asset]]),
          pages: loadedPages,
          documentName: name,
          documentPath: filePath,
          activeLoan: loanCtx,
          securityReport,
          securityApproved: false,
          securityBannerDismissed: false,
        });
        const nextState = upsertOpenedTab(tabsRef.current, newTab);
        tabsRef.current = nextState.tabs;
        activeTabIdRef.current = nextState.activeTabId;
        setTabs(nextState.tabs);
        setActiveTabId(nextState.activeTabId);
        lastClickedIndexRef.current = null;
        setPendingDropAssets(null);
        setPendingDropTab(null);
        window.setTimeout(() => {
          setScrollToPageSignal({ pageNumber: 1, seq: Date.now() });
        }, 30);
      } catch (err) {
        notify(
          `Could not open PDF: ${err instanceof Error ? err.message : String(err)}`,
          true
        );
      }
    },
    [handleSelectTab, notify]
  );

  // Open either a PDF or converted image file as a new tab
  const openSourceAsTab = useCallback(
    async (
      file: OpenFileResult,
      loanCtx: ActiveLoanContext | null = null,
      provenance: OpenProvenance = { sourceLabel: "Local File" }
    ) => {
      if (file.kind === "image") {
        const srcId = nextId("src");
        const asset: SourceAsset = {
          id: srcId,
          kind: "image",
          name: file.name,
          bytes: file.bytes,
          mimeType: file.mimeType || "image/jpeg",
        };
        const imgPages = [createImagePageRef(srcId)];
        const pdfName = file.name.replace(/\.[^.]+$/, "") + ".pdf";
        const newTab = createDocumentTab({
          id: nextId("tab"),
          sources: new Map([[srcId, asset]]),
          pages: imgPages,
          documentName: pdfName,
          documentPath: null,
          activeLoan: loanCtx,
          isDirty: true,
          securityReport: {
            riskLevel: "safe",
            findings: [],
            links: [],
            hasActiveThreats: false,
            hasInvalidHeader: false,
            hasInteractiveForms: false,
            hasDigitalSignatures: false,
            scannedAt: Date.now(),
            provenance,
          },
        });
        const nextState = upsertOpenedTab(tabsRef.current, newTab);
        tabsRef.current = nextState.tabs;
        activeTabIdRef.current = nextState.activeTabId;
        setTabs(nextState.tabs);
        setActiveTabId(nextState.activeTabId);
        lastClickedIndexRef.current = null;
        setPendingDropAssets(null);
        setPendingDropTab(null);
        window.setTimeout(() => {
          setScrollToPageSignal({ pageNumber: 1, seq: Date.now() });
        }, 30);
        return;
      }
      await openPdfBytes(file.bytes, file.name, file.path || null, loanCtx, provenance);
    },
    [openPdfBytes]
  );

  // Load saved stamps & Encompass connection status on mount, signal ready for OS open-file
  useEffect(() => {
    (async () => {
      if (!window.clearPdf) return;
      try {
        const [loadedStamps, encStatus, loadedRecents, loadedAiStatus, loadedOutlookStatus] =
          await Promise.all([
            window.clearPdf.loadStamps(),
            window.clearPdf.encompass.getStatus(),
            window.clearPdf.recents?.list ? window.clearPdf.recents.list() : Promise.resolve([]),
            window.clearPdf.ai?.getStatus ? window.clearPdf.ai.getStatus() : Promise.resolve(null),
            window.clearPdf.outlook?.getStatus
              ? window.clearPdf.outlook.getStatus()
              : Promise.resolve(null),
          ]);
        setStamps(loadedStamps);
        if (loadedStamps.length > 0) setActiveStampId(loadedStamps[0].id);
        setEncompassConnected(encStatus.configured);
        setRecentFiles(loadedRecents);
        if (loadedAiStatus) setAiStatus(loadedAiStatus);
        if (loadedOutlookStatus) setOutlookStatus(loadedOutlookStatus);
      } catch {
        // Still allow PDFs to open even if local settings failed to load
      } finally {
        window.clearPdf.signalRendererReady();
      }
    })();
  }, []);

  // Listen for live recent-files updates (e.g. from Save / Finder / another window)
  useEffect(() => {
    if (!window.clearPdf?.recents?.onUpdated) return;
    return window.clearPdf.recents.onUpdated(setRecentFiles);
  }, []);

  // Listen for OS double-clicked / external opened files
  useEffect(() => {
    if (!window.clearPdf) return;
    return window.clearPdf.onExternalFileOpen((file: OpenFileResult) => {
      void openSourceAsTab(file, null);
    });
  }, [openSourceAsTab]);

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

  const buildEncompassUploadBytes = useCallback(
    async (compressUnder10: boolean) => {
      if (!compressUnder10) {
        return await buildCurrentPdfBytes();
      }
      const res = await compressPdfToTargetMb(sources, pages, 10, {
        grayscale: false,
        flatten: true,
      });
      return res.bytes;
    },
    [buildCurrentPdfBytes, sources, pages]
  );

  const buildAiDocumentContext = useCallback((): AiDocumentContext => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!tab) {
      return {
        hasDocument: false,
        documentName: "",
        totalPages: 0,
        currentPage: 1,
        selectedPages: [],
        openTabNames: tabsRef.current.map((t) => t.documentName),
      };
    }
    const selectedPages = tab.pages
      .map((p, idx) => (tab.selectedPageIds.has(p.id) ? idx + 1 : -1))
      .filter((n) => n > 0);
    return {
      hasDocument: tab.pages.length > 0,
      documentName: tab.documentName,
      totalPages: tab.pages.length,
      currentPage: tab.currentPage,
      selectedPages,
      activeLoanLabel: tab.activeLoan
        ? `${tab.activeLoan.borrowerName} #${tab.activeLoan.loanNumber}`
        : undefined,
      openTabNames: tabsRef.current.map((t) => t.documentName),
    };
  }, []);

  const runSignatureAuditFlow = useCallback(
    async (thorough = false): Promise<{ ok: boolean; summary: string }> => {
      if (!window.clearPdf?.ai) {
        return { ok: false, summary: "Smart AI bridge is unavailable." };
      }
      if (!aiStatus.configured) {
        setShowAiSettingsModal(true);
        return { ok: false, summary: "Add your Gemini API key in AI Settings first." };
      }
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!tab || tab.pages.length === 0) {
        return { ok: false, summary: "Open a PDF first before auditing signatures." };
      }

      setAuditLoading(true);
      try {
        const bytes = await buildPdfBytes(tab.sources, tab.pages, {
          flatten: false,
          rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
        });
        const res = await window.clearPdf.ai.runSignatureAudit({
          bytes,
          documentName: tab.documentName,
          totalPages: tab.pages.length,
          thorough,
        });
        setAuditResult({ tabId: tab.id, data: res });
        if (!res.ok) {
          notify(res.error || res.summary, true);
        }
        return { ok: res.ok, summary: res.summary };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Signature audit failed.";
        notify(msg, true);
        return { ok: false, summary: msg };
      } finally {
        setAuditLoading(false);
      }
    },
    [aiStatus.configured, notify]
  );

  const executeAiAction = useCallback(
    async (action: AiActionCall): Promise<{ ok: boolean; summary: string; detail?: string }> => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;

      const pickPageIdsFromNums = (rawNums: unknown): { ids: Set<string>; validNums: number[] } => {
        if (!tab || !Array.isArray(rawNums)) return { ids: new Set(), validNums: [] };
        const ids = new Set<string>();
        const validNums: number[] = [];
        for (const item of rawNums) {
          const n = Math.round(Number(item));
          if (Number.isFinite(n) && n >= 1 && n <= tab.pages.length) {
            ids.add(tab.pages[n - 1].id);
            validNums.push(n);
          }
        }
        return { ids, validNums };
      };

      switch (action.name) {
        case "jump_to_page": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          const pageNum = Math.max(1, Math.min(tab.pages.length, Math.round(Number(action.args.pageNumber) || 1)));
          setShowPageGrid(false);
          updateTabById(tab.id, (cur) => ({ ...cur, currentPage: pageNum }));
          setScrollToPageSignal({ pageNumber: pageNum, seq: Date.now() });
          return { ok: true, summary: `Jumped to Page ${pageNum}` };
        }
        case "move_pages": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          const { ids, validNums } = pickPageIdsFromNums(action.args.pageNumbers);
          if (ids.size === 0) return { ok: false, summary: "No valid page numbers specified." };
          const targetPos = Math.max(
            1,
            Math.min(tab.pages.length, Math.round(Number(action.args.targetPosition) || 1))
          );
          const nextPages = movePagesToPosition(tab.pages, ids, targetPos);
          const firstMovedIdx = nextPages.findIndex((p) => ids.has(p.id));
          const newPos = firstMovedIdx >= 0 ? firstMovedIdx + 1 : targetPos;
          updateTabById(tab.id, (cur) => ({
            ...cur,
            undoStack: [...cur.undoStack.slice(-39), { pages: cur.pages, cutAfterIndices: cur.cutAfterIndices }],
            redoStack: [],
            pages: nextPages,
            currentPage: newPos,
            isDirty: true,
          }));
          setScrollToPageSignal({ pageNumber: newPos, seq: Date.now() });
          return {
            ok: true,
            summary: `Moved Page ${validNums.join(", ")} → Page ${newPos} (⌘Z to undo)`,
          };
        }
        case "delete_pages": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          const { ids, validNums } = pickPageIdsFromNums(action.args.pageNumbers);
          if (ids.size === 0) return { ok: false, summary: "No valid page numbers specified." };
          if (ids.size >= tab.pages.length) {
            return { ok: false, summary: "Cannot delete every page in the document." };
          }
          if (
            !window.confirm(
              `Delete page${validNums.length === 1 ? "" : "s"} ${validNums.join(", ")} from "${tab.documentName}"?`
            )
          ) {
            return { ok: false, summary: "Canceled page deletion." };
          }
          const nextPages = deletePagesByIds(tab.pages, ids);
          const nextCuts = tab.cutAfterIndices.filter((i) => i < nextPages.length - 1);
          updateTabById(tab.id, (cur) => ({
            ...cur,
            undoStack: [...cur.undoStack.slice(-39), { pages: cur.pages, cutAfterIndices: cur.cutAfterIndices }],
            redoStack: [],
            pages: nextPages,
            cutAfterIndices: nextCuts,
            selectedPageIds: new Set(),
            currentPage: Math.min(cur.currentPage, nextPages.length),
            isDirty: true,
          }));
          return {
            ok: true,
            summary: `Removed Page ${validNums.join(", ")} (⌘Z to undo)`,
          };
        }
        case "rotate_pages": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          const { ids, validNums } = pickPageIdsFromNums(action.args.pageNumbers);
          if (ids.size === 0) return { ok: false, summary: "No valid page numbers specified." };
          const rawDeg = Number(action.args.degrees);
          const deg: 90 | 180 | 270 = rawDeg === 180 || rawDeg === 270 ? rawDeg : 90;
          const nextPages = rotatePagesByIds(tab.pages, ids, deg);
          updateTabById(tab.id, (cur) => ({
            ...cur,
            undoStack: [...cur.undoStack.slice(-39), { pages: cur.pages, cutAfterIndices: cur.cutAfterIndices }],
            redoStack: [],
            pages: nextPages,
            isDirty: true,
          }));
          return {
            ok: true,
            summary: `Rotated Page ${validNums.join(", ")} by ${deg}° (⌘Z to undo)`,
          };
        }
        case "open_page_grid": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          const openGrid = Boolean(action.args.open ?? true);
          setShowPageGrid(openGrid);
          return { ok: true, summary: openGrid ? "Opened Page Grid view" : "Returned to Reader view" };
        }
        case "read_document": {
          if (!tab || tab.pages.length === 0) {
            return { ok: false, summary: "No PDF is open." };
          }
          if (!window.clearPdf?.ai?.analyzeDocument) {
            return { ok: false, summary: "Document reading bridge is unavailable." };
          }
          const question = String(
            action.args.question || "Read and answer the user's question about this document."
          ).trim();
          const { ids, validNums } = pickPageIdsFromNums(action.args.pageNumbers);
          const pagesToRead = ids.size > 0 ? tab.pages.filter((p) => ids.has(p.id)) : tab.pages;
          const bytes = await buildPdfBytes(tab.sources, pagesToRead, {
            flatten: false,
            rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
          });
          const res = await window.clearPdf.ai.analyzeDocument({
            bytes,
            documentName: tab.documentName,
            totalPages: tab.pages.length,
            currentPage: tab.currentPage,
            question,
            ...(validNums.length > 0 ? { pageNumbers: validNums } : {}),
          });
          if (!res.ok || !res.answer) {
            return { ok: false, summary: res.error || "Could not read document." };
          }
          return {
            ok: true,
            summary:
              validNums.length > 0
                ? `Read Page ${validNums.join(", ")} of ${tab.documentName}`
                : `Read ${tab.documentName}`,
            detail: res.answer,
          };
        }
        case "run_signature_audit": {
          const thorough = Boolean(action.args.thorough);
          const auditOutcome = await runSignatureAuditFlow(thorough);
          return { ok: auditOutcome.ok, summary: auditOutcome.summary };
        }
        case "open_scan_cleanup": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          setShowScanCleanupModal(true);
          return { ok: true, summary: "Opened Scan Clean Up" };
        }
        case "open_compress_modal": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          setShowCompressModal(true);
          return { ok: true, summary: "Opened Compress PDF" };
        }
        case "open_encompass_save": {
          if (!tab || tab.pages.length === 0) return { ok: false, summary: "No PDF is open." };
          setPendingCompressedUploadBytes(null);
          setShowSaveToEfolderModal(true);
          return { ok: true, summary: "Opened Save to Encompass eFolder" };
        }
        case "open_encompass_browse": {
          setEncompassTab("browse");
          setPendingCompressedUploadBytes(null);
          setShowEncompass(true);
          return { ok: true, summary: "Opened Encompass eFolder Drawer" };
        }
        case "open_local_file": {
          const filePath = String(action.args.filePath || "").trim();
          if (!filePath || !window.clearPdf?.readFilePath) {
            return { ok: false, summary: "Invalid local file path." };
          }
          const loaded = await window.clearPdf.readFilePath(filePath);
          if (!loaded) {
            return { ok: false, summary: `Could not open ${filePath}` };
          }
          await openSourceAsTab(loaded, null);
          return { ok: true, summary: `Opened ${loaded.name} in new tab` };
        }
        case "open_outlook_attachment": {
          const messageId = String(action.args.messageId || "");
          const attachmentId = String(action.args.attachmentId || "");
          const filename = String(action.args.filename || "attachment.pdf");
          const insertIntoCurrent = Boolean(action.args.insertIntoCurrent);
          if (!messageId || !attachmentId || !window.clearPdf?.outlook) {
            return { ok: false, summary: "Missing Outlook attachment ID." };
          }
          const downloaded = await window.clearPdf.outlook.downloadAttachment(
            messageId,
            attachmentId,
            filename
          );
          if (!downloaded.ok || !downloaded.file) {
            return { ok: false, summary: downloaded.error || `Could not download ${filename}.` };
          }
          if (insertIntoCurrent && tab && tab.pages.length > 0) {
            const newAsset: SourceAsset = {
              id: nextId("src"),
              kind: downloaded.file.kind,
              name: downloaded.file.name,
              bytes: downloaded.file.bytes,
              mimeType: downloaded.file.mimeType,
            };
            const provenance: OpenProvenance = { sourceLabel: "Outlook" };
            const check = inspectInsertedPdfAssets([newAsset], provenance);
            if (check.blockedError) {
              return { ok: false, summary: check.blockedError };
            }
            let insertedPages: PageRef[];
            if (newAsset.kind === "pdf") {
              try {
                insertedPages = await loadPdfPages(newAsset.id, newAsset.bytes);
              } catch {
                insertedPages = await loadPdfPagesFallback(newAsset.id, newAsset.bytes);
              }
            } else {
              insertedPages = [createImagePageRef(newAsset.id)];
            }
            const updatedPages = insertPagesAt(tab.pages, tab.currentPage, insertedPages);
            const mergedReport = check.report
              ? mergeSecurityReports(tab.securityReport, check.report)
              : tab.securityReport;
            const forcePause = Boolean(
              check.report &&
                safetySettingsRef.current.verificationEnabled &&
                check.report.riskLevel === "high"
            );
            updateTabById(tab.id, (cur) => ({
              ...cur,
              sources: new Map(cur.sources).set(newAsset.id, newAsset),
              undoStack: [
                ...cur.undoStack.slice(-39),
                { pages: cur.pages, cutAfterIndices: cur.cutAfterIndices },
              ],
              redoStack: [],
              pages: updatedPages,
              isDirty: true,
              ...(mergedReport !== undefined ? { securityReport: mergedReport } : {}),
              ...(forcePause ? { securityApproved: false, securityBannerDismissed: false } : {}),
            }));
            return {
              ok: true,
              summary: `Inserted ${downloaded.file.name} after Page ${tab.currentPage} (⌘Z to undo)`,
            };
          }
          await openSourceAsTab(downloaded.file, null, { sourceLabel: "Outlook" });
          return { ok: true, summary: `Opened ${downloaded.file.name} from Outlook` };
        }
        case "draft_email": {
          const to = Array.isArray(action.args.to) ? action.args.to.map(String).filter(Boolean) : [];
          const cc = Array.isArray(action.args.cc) ? action.args.cc.map(String).filter(Boolean) : [];
          const subject = String(
            action.args.subject || (tab?.documentName ? tab.documentName.replace(/\.pdf$/i, "") : "Closing Documents")
          );
          const body = String(action.args.body || "");
          const attachCurrentPdf =
            action.args.attachCurrentPdf === undefined ? Boolean(tab && tab.pages.length > 0) : Boolean(action.args.attachCurrentPdf);
          setEmailDraftInitial({ to, cc, subject, body, attachCurrentPdf });
          setShowEmailDraftModal(true);
          return { ok: true, summary: "Opened email draft preview" };
        }
        default:
          return { ok: false, summary: `Unknown action: ${action.name}` };
      }
    },
    [updateTabById, runSignatureAuditFlow, openSourceAsTab]
  );

  const handleAiPromptSubmit = useCallback(
    async (prompt: string) => {
      if (!window.clearPdf?.ai) return;
      if (!aiStatus.configured) {
        setShowAiSettingsModal(true);
        notify("Paste your Gemini API key in AI Settings first.", true);
        return;
      }

      const userEntryId = nextId("ai");
      setAiEntries((prev) => [...prev, { id: userEntryId, role: "user", text: prompt }]);
      setAiRunning(true);

      try {
        const docContext = buildAiDocumentContext();
        let pdfBytes: Uint8Array | undefined;
        const tab = activeTabIdRef.current
          ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
          : null;
        if (tab && tab.pages.length > 0 && shouldAttachDocumentBytes(prompt, docContext)) {
          pdfBytes = await buildPdfBytes(tab.sources, tab.pages, {
            flatten: false,
            rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
          });
        }

        const history: AiCommandMessage[] = aiEntries.slice(-8).map((e) => ({
          role: e.role,
          text: e.text,
        }));

        const res = await window.clearPdf.ai.runCommand({
          prompt,
          history,
          docContext,
          pdfBytes,
        });

        if (!res.ok) {
          setAiEntries((prev) => [
            ...prev,
            {
              id: nextId("ai"),
              role: "assistant",
              text: res.error || "Could not complete request.",
              isError: true,
            },
          ]);
          return;
        }

        const badges: string[] = [];
        for (const action of res.actions) {
          const outcome = await executeAiAction(action);
          badges.push(outcome.summary);
        }

        const replyText =
          res.replyText ||
          (badges.length > 0 ? "Done." : "Ready for your next command.");

        setAiEntries((prev) => [
          ...prev,
          {
            id: nextId("ai"),
            role: "assistant",
            text: replyText,
            actionBadges: badges.length > 0 ? badges : undefined,
            localFiles: res.localFiles,
            outlookAttachments: res.outlookAttachments,
          },
        ]);
      } catch (err) {
        setAiEntries((prev) => [
          ...prev,
          {
            id: nextId("ai"),
            role: "assistant",
            text: err instanceof Error ? err.message : "AI command failed.",
            isError: true,
          },
        ]);
      } finally {
        setAiRunning(false);
      }
    },
    [aiStatus.configured, aiEntries, buildAiDocumentContext, executeAiAction, notify]
  );

  const stopLiveVoice = useCallback(async () => {
    liveAudioRef.current?.stop();
    liveAudioRef.current = null;
    setLiveStatus("idle");
    setLiveInputCaption("");
    setLiveOutputCaption("");
    if (window.clearPdf?.ai) {
      await window.clearPdf.ai.liveStop().catch(() => {});
    }
  }, []);

  const handleToggleLiveVoice = useCallback(async () => {
    if (!window.clearPdf?.ai) return;
    if (liveTogglingRef.current) return;
    liveTogglingRef.current = true;
    try {
      if (liveStatusRef.current === "connecting" || liveStatusRef.current === "connected") {
        await stopLiveVoice();
        return;
      }
      if (!aiStatus.configured) {
        setShowAiBar(true);
        setShowAiSettingsModal(true);
        notify("Paste your Gemini API key in AI Settings to use Live Voice.", true);
        return;
      }

      // Check/request macOS microphone permission cleanly BEFORE Keychain decrypt or WebSocket connect
      if (window.clearPdf.ai.checkMicPermission) {
        const micPerm = await window.clearPdf.ai.checkMicPermission();
        if (!micPerm.ok) {
          setShowAiBar(true);
          notify(
            micPerm.error ||
              "Microphone permission is required for Live Voice. Enable it in System Settings.",
            true
          );
          return;
        }
      }

      setShowAiBar(true);
      setLiveStatus("connecting");
      setLiveInputCaption("");
      setLiveOutputCaption("");

      const engine = new LiveAudioEngine();
      liveAudioRef.current = engine;
      const docContext = buildAiDocumentContext();
      const activeTab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (activeTab && activeTab.pages.length > 0) {
        try {
          const preview = await Promise.race([
            extractDocumentTextForAi(
              activeTab.sources,
              activeTab.pages,
              activeTab.currentPage,
              12_000
            ),
            new Promise<string>((resolve) => window.setTimeout(() => resolve(""), 2500)),
          ]);
          if (preview) {
            docContext.documentTextPreview = preview;
          }
        } catch {
          // Non-fatal; Live Voice still has read_document for full PDF reading
        }
      }
      const startRes = await window.clearPdf.ai.liveStart(docContext);
      if (!startRes.ok) {
        await stopLiveVoice();
        setLiveStatus("error");
        notify(startRes.error || "Could not start Gemini Live Voice.", true);
        return;
      }

      await engine.startMic((pcmChunkBase64) => {
        window.clearPdf?.ai?.liveSendAudio(pcmChunkBase64);
      });
      setLiveStatus("connected");
    } catch (err) {
      await stopLiveVoice();
      notify(
        err instanceof Error ? `Mic unavailable: ${err.message}` : "Could not access microphone.",
        true
      );
    } finally {
      liveTogglingRef.current = false;
    }
  }, [aiStatus.configured, buildAiDocumentContext, notify, stopLiveVoice]);

  // Listen for Gemini Live events from main process
  useEffect(() => {
    if (!window.clearPdf?.ai?.onLiveEvent) return;
    return window.clearPdf.ai.onLiveEvent((evt) => {
      switch (evt.type) {
        case "status":
          if (evt.status === "connecting") setLiveStatus("connecting");
          else if (evt.status === "connected") setLiveStatus("connected");
          else if (evt.status === "closed") {
            liveAudioRef.current?.stop();
            liveAudioRef.current = null;
            setLiveStatus("idle");
          } else if (evt.status === "error") {
            liveAudioRef.current?.stop();
            liveAudioRef.current = null;
            setLiveStatus("error");
            if (evt.message) notify(evt.message, true);
          }
          break;
        case "audio":
          liveAudioRef.current?.playPcm24k(evt.data);
          break;
        case "interrupted":
          liveAudioRef.current?.clearPlayback();
          break;
        case "input_transcript":
          setLiveInputCaption(evt.text);
          break;
        case "output_transcript":
          setLiveOutputCaption(evt.text);
          break;
        case "tool_call": {
          if (evt.localFiles && evt.localFiles.length > 0) {
            setAiEntries((prev) => [
              ...prev,
              {
                id: nextId("ai"),
                role: "assistant",
                text: `Found ${evt.localFiles!.length} matching local file(s):`,
                localFiles: evt.localFiles,
              },
            ]);
          }
          if (evt.outlookAttachments && evt.outlookAttachments.length > 0) {
            setAiEntries((prev) => [
              ...prev,
              {
                id: nextId("ai"),
                role: "assistant",
                text: `Found ${evt.outlookAttachments!.length} matching Outlook email attachment(s):`,
                outlookAttachments: evt.outlookAttachments,
              },
            ]);
          }
          if (evt.calls.length > 0) {
            void (async () => {
              const responses: Array<{
                id: string;
                name: string;
                response: Record<string, unknown>;
              }> = [];
              const badges: string[] = [];
              for (const call of evt.calls) {
                const outcome = await executeAiAction(call);
                badges.push(outcome.summary);
                responses.push({
                  id: call.id,
                  name: call.name,
                  response: {
                    ok: outcome.ok,
                    summary: outcome.summary,
                    ...(outcome.detail ? { answer: outcome.detail } : {}),
                  },
                });
              }
              if (badges.length > 0) {
                setAiEntries((prev) => [
                  ...prev,
                  {
                    id: nextId("ai"),
                    role: "assistant",
                    text: "",
                    actionBadges: badges,
                  },
                ]);
              }
              window.clearPdf?.ai?.liveSendToolResults(responses);
            })();
          }
          break;
        }
        case "error":
          notify(evt.message, true);
          break;
      }
    });
  }, [executeAiAction, notify]);

  // Clean up Live mic on window unmount
  useEffect(() => {
    return () => {
      liveAudioRef.current?.stop();
      void window.clearPdf?.ai?.liveStop().catch(() => {});
    };
  }, []);

  const handleOpenDialog = useCallback(async () => {
    if (!window.clearPdf) return;
    const files = await window.clearPdf.openPdfDialog(true);
    if (files.length === 0) return;
    for (const f of files) {
      await openSourceAsTab(f, null, { sourceLabel: "Local File" });
    }
  }, [openSourceAsTab]);

  const handleOpenRecent = useCallback(
    async (filePath: string) => {
      if (!window.clearPdf?.recents) return;
      const res = await window.clearPdf.recents.open(filePath);
      if (res.ok && res.file) {
        await openSourceAsTab(res.file, null, { sourceLabel: "Recent File" });
      } else {
        notify(res.error || "Could not open recent file.", true);
      }
    },
    [openSourceAsTab, notify]
  );

  const handleClearRecents = useCallback(async () => {
    if (!window.clearPdf?.recents) return;
    await window.clearPdf.recents.clear();
    notify("Cleared recent files");
  }, [notify]);

  const handleSave = useCallback(async () => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!window.clearPdf || !tab || tab.pages.length === 0) return;
    try {
      const bytes = await buildPdfBytes(tab.sources, tab.pages, {
        flatten: flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
      });
      const res = await window.clearPdf.savePdf(tab.documentPath, bytes, tab.documentName);
      if (res.ok && res.path) {
        updateTabById(tab.id, (cur) => ({
          ...cur,
          documentPath: res.path ?? cur.documentPath,
          documentName: res.name || cur.documentName,
          isDirty: false,
        }));
        notify(`Saved ${res.name || tab.documentName}`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Save failed", true);
    }
  }, [flattenOnSave, updateTabById, notify]);

  const handleSaveAs = useCallback(async () => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!window.clearPdf || !tab || tab.pages.length === 0) return;
    try {
      const bytes = await buildPdfBytes(tab.sources, tab.pages, {
        flatten: flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
      });
      const res = await window.clearPdf.savePdfAs(bytes, tab.documentName);
      if (res.ok && res.path) {
        updateTabById(tab.id, (cur) => ({
          ...cur,
          documentPath: res.path ?? cur.documentPath,
          documentName: res.name || cur.documentName,
          isDirty: false,
        }));
        notify(`Saved ${res.name || tab.documentName}`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Save As failed", true);
    }
  }, [flattenOnSave, updateTabById, notify]);

  const handleEmail = useCallback(() => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!tab || tab.pages.length === 0) return;
    setEmailDraftInitial(null);
    setShowEmailDraftModal(true);
  }, []);

  const handleSendToESign = useCallback(async () => {
    if (!window.clearPdf?.esign) {
      notify("DocuEgan E-Sign Studio is available in the Egan PDF desktop app.", true);
      return;
    }
    if (sendingESignRef.current) return;
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!tab || tab.pages.length === 0) {
      const res = await window.clearPdf.esign.openStudio(null);
      if (!res.ok) notify(res.error || "Could not open DocuEgan E-Sign Studio.", true);
      return;
    }
    sendingESignRef.current = true;
    setIsSendingESign(true);
    try {
      const bytes = await buildPdfBytes(tab.sources, tab.pages, {
        flatten: flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
      });
      const res = await window.clearPdf.esign.openStudio({
        filename: tab.documentName || "Document.pdf",
        bytes,
      });
      if (!res.ok) {
        notify(res.error || "Could not open DocuEgan E-Sign Studio.", true);
      } else {
        notify("Opened DocuEgan E-Sign Studio with your PDF ready to tag & send.");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not stage PDF for E-Sign.", true);
    } finally {
      sendingESignRef.current = false;
      setIsSendingESign(false);
    }
  }, [flattenOnSave, notify]);

  const handlePrint = useCallback(() => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!tab || tab.pages.length === 0) {
      notify("Open a PDF first to print.", true);
      return;
    }
    setPrintError(null);
    setPrintBusyLabel("");
    setShowPrintModal(true);
  }, [notify]);

  const handleExecutePrint = useCallback(
    async (opts: {
      pageNumbers: number[];
      printerName: string;
      copies: number;
      color: boolean;
      duplex: PrintDuplexMode;
    }) => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!tab || tab.pages.length === 0) {
        setShowPrintModal(false);
        return;
      }
      const chosenPages = opts.pageNumbers
        .map((n) => tab.pages[n - 1])
        .filter((p): p is PageRef => Boolean(p));
      if (chosenPages.length === 0) {
        setPrintError("Select at least one page to print.");
        return;
      }
      if (printingRef.current) return;
      printingRef.current = true;
      setIsPrinting(true);
      setPrintError(null);
      setPrintBusyLabel("Preparing pages…");

      try {
        const bytes = await buildPdfBytes(tab.sources, chosenPages, {
          flatten: true,
          rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
        });

        if (window.clearPdf?.printPdfDirect) {
          setPrintBusyLabel("Sending to printer…");
          const res = await window.clearPdf.printPdfDirect({
            bytes,
            filename: tab.documentName,
            printerName: opts.printerName,
            copies: opts.copies,
            color: opts.color,
            duplex: opts.duplex,
          });
          if (res.ok) {
            printingRef.current = false;
            setIsPrinting(false);
            setPrintBusyLabel("");
            setShowPrintModal(false);
            notify(
              `${res.message || "Sent to printer"} (${chosenPages.length} page${
                chosenPages.length === 1 ? "" : "s"
              })`
            );
            return;
          }
          if (!res.fallbackToWindowPrint) {
            printingRef.current = false;
            setIsPrinting(false);
            setPrintBusyLabel("");
            setPrintError(res.error || "Could not print document.");
            return;
          }
        }

        // Windows / browser fallback: render ONLY chosen pages off-blocking and print via Chromium
        setPrintBusyLabel(`Rendering ${chosenPages.length} page(s)…`);
        const rendered = await renderPagesForPrint(tab.sources, chosenPages);
        setShowPrintModal(false);
        setPrintBusyLabel("");
        setPrintJob({
          title: formatPrintJobTitle(tab.documentName),
          pages: rendered,
          options: {
            silent: Boolean(opts.printerName),
            deviceName: opts.printerName || undefined,
            copies: opts.copies,
            color: opts.color,
            duplex: opts.duplex,
          },
        });
      } catch (err) {
        printingRef.current = false;
        setIsPrinting(false);
        setPrintBusyLabel("");
        setPrintError(err instanceof Error ? err.message : "Could not print document.");
      }
    },
    [notify]
  );

  const handleOpenInSystemPrint = useCallback(
    async (pageNumbers: number[]) => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!tab || tab.pages.length === 0) return;
      const chosenPages = pageNumbers
        .map((n) => tab.pages[n - 1])
        .filter((p): p is PageRef => Boolean(p));
      if (chosenPages.length === 0) {
        setPrintError("Select at least one page.");
        return;
      }
      if (printingRef.current) return;
      printingRef.current = true;
      setIsPrinting(true);
      setPrintError(null);
      setPrintBusyLabel("Opening in viewer…");

      try {
        const bytes = await buildPdfBytes(tab.sources, chosenPages, {
          flatten: true,
          rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
        });
        if (window.clearPdf?.printPdfDirect) {
          const res = await window.clearPdf.printPdfDirect({
            bytes,
            filename: tab.documentName,
            openInSystemViewer: true,
          });
          if (res.ok) {
            setShowPrintModal(false);
            notify(res.message || "Opened selected pages for printing.");
          } else {
            setPrintError(res.error || "Could not open viewer.");
          }
        }
      } catch (err) {
        setPrintError(err instanceof Error ? err.message : "Could not prepare PDF.");
      } finally {
        printingRef.current = false;
        setIsPrinting(false);
        setPrintBusyLabel("");
      }
    },
    [notify]
  );

  useEffect(() => {
    if (!printJob) return;
    let cancelled = false;
    const prevTitle = document.title;

    void (async () => {
      try {
        await new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r()))
        );
        const imgs = Array.from(
          document.querySelectorAll<HTMLImageElement>(".egan-print-sheet img")
        );
        await Promise.all(
          imgs.map(async (img) => {
            if (typeof img.decode === "function") {
              await img.decode().catch(() => {});
            } else if (!img.complete) {
              await new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              });
            }
          })
        );
        if (cancelled) return;
        document.title = printJob.title;
        if (window.clearPdf?.printWindow) {
          const res = await window.clearPdf.printWindow(printJob.options);
          if (!res.ok && res.error) {
            notify(res.error, true);
          }
        } else {
          window.print();
        }
      } catch (err) {
        if (!cancelled) {
          notify(err instanceof Error ? err.message : "Print failed.", true);
        }
      } finally {
        document.title = prevTitle;
        for (const p of printJob.pages) {
          URL.revokeObjectURL(p.url);
        }
        if (!cancelled) {
          setPrintJob(null);
          setIsPrinting(false);
          printingRef.current = false;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [printJob, notify]);

  const inspectInsertedPdfAssets = useCallback(
    (
      assets: SourceAsset[],
      provenance?: OpenProvenance
    ): { blockedError?: string; report: PdfSecurityReport | null } => {
      let combined: PdfSecurityReport | null = null;
      for (const a of assets) {
        if (a.kind !== "pdf") continue;
        const rep = scanPdfSecurity(a.bytes, a.name, provenance);
        if (rep.hasInvalidHeader) {
          return {
            blockedError: rep.findings[0]?.detail || `Blocked "${a.name}": not a valid PDF file.`,
            report: rep,
          };
        }
        combined = combined ? mergeSecurityReports(combined, rep) : rep;
      }
      return { report: combined };
    },
    []
  );

  const escalateTabSecurity = useCallback(
    (tabId: string, incoming: PdfSecurityReport | null) => {
      if (!incoming || (incoming.findings.length === 0 && incoming.links.length === 0)) return;
      const isTrusted = matchTrustedSender(
        safetySettingsRef.current,
        incoming.provenance?.senderEmail
      ).trusted;
      const shouldQuarantine =
        safetySettingsRef.current.verificationEnabled &&
        incoming.riskLevel === "high" &&
        !isTrusted;
      updateTabById(tabId, (cur) => ({
        ...cur,
        securityReport: mergeSecurityReports(cur.securityReport, incoming),
        ...(shouldQuarantine ? { securityApproved: false, securityBannerDismissed: false } : {}),
      }));
    },
    [updateTabById]
  );

  const handleDisarmActiveTab = useCallback(async () => {
    const tab = activeTabIdRef.current
      ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
      : null;
    if (!tab || tab.pages.length === 0 || tab.securityReport?.hasInvalidHeader || disarmingRef.current) {
      return;
    }
    disarmingRef.current = true;
    setIsDisarming(true);
    setDisarmProgress({ done: 0, total: tab.pages.length });
    try {
      const safeBytes = await disarmPdfToSafeBytes(tab.sources, tab.pages, (done, total) => {
        setDisarmProgress({ done, total });
      });
      for (const oldSrcId of tab.sources.keys()) {
        clearPdfRenderCache(oldSrcId);
      }
      const srcId = nextId("src");
      const safeName = tab.documentName.startsWith("Safe_")
        ? tab.documentName
        : `Safe_${tab.documentName}`;
      const asset: SourceAsset = {
        id: srcId,
        kind: "pdf",
        name: safeName,
        bytes: safeBytes,
        mimeType: "application/pdf",
      };
      const loadedPages = await loadPdfPages(srcId, safeBytes);
      updateTabById(tab.id, (cur) => ({
        ...cur,
        documentName: safeName,
        documentPath: null,
        sources: new Map([[srcId, asset]]),
        undoStack: [],
        redoStack: [],
        pages: loadedPages,
        cutAfterIndices: [],
        selectedPageIds: new Set(),
        isDirty: true,
        securityReport: createDisarmedReport(cur.securityReport?.provenance),
        securityApproved: true,
        securityBannerDismissed: false,
      }));
      setShowPageGrid(false);
      notify("Disarmed into a clean safe PDF — original file on disk was not modified.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not disarm PDF.", true);
    } finally {
      disarmingRef.current = false;
      setIsDisarming(false);
      setDisarmProgress(null);
    }
  }, [updateTabById, notify]);

  const handleOpenExternalLink = useCallback(
    async (link: PdfPageLink) => {
      if (link.blocked || !link.url) {
        notify(link.warningReason || "Blocked unsafe PDF link.", true);
        return;
      }
      if (link.suspicious) {
        const detail = link.warningReason ? `\n\nReason: ${link.warningReason}` : "";
        const ok = window.confirm(
          `Open this suspicious link in your browser?\n\n${link.url}${detail}`
        );
        if (!ok) return;
      }
      try {
        if (window.clearPdf?.openExternalUrl) {
          const res = await window.clearPdf.openExternalUrl(link.url);
          if (!res.ok) {
            notify(res.error || "Could not open link.", true);
          }
          return;
        }
        window.open(link.url, "_blank", "noopener,noreferrer");
      } catch (err) {
        notify(err instanceof Error ? err.message : "Could not open link.", true);
      }
    },
    [notify]
  );

  const handleOpenOutlookAttachment = useCallback(
    async (item: OutlookAttachmentItem, insertIntoCurrent: boolean) => {
      if (!window.clearPdf?.outlook) return;
      const res = await window.clearPdf.outlook.downloadAttachment(
        item.messageId,
        item.attachmentId,
        item.name
      );
      if (!res.ok || !res.file) {
        notify(res.error || `Could not open ${item.name}`, true);
        return;
      }
      const provenance: OpenProvenance = {
        sourceLabel: "Outlook",
        senderEmail: item.fromEmail || undefined,
        senderName: item.fromName || undefined,
      };
      if (insertIntoCurrent && pages.length > 0 && activeTabIdRef.current) {
        const asset: SourceAsset = {
          id: nextId("src"),
          kind: res.file.kind,
          name: res.file.name,
          bytes: res.file.bytes,
          mimeType: res.file.mimeType,
        };
        const check = inspectInsertedPdfAssets([asset], provenance);
        if (check.blockedError) {
          notify(check.blockedError, true);
          return;
        }
        const insertedPages =
          asset.kind === "pdf"
            ? await loadPdfPages(asset.id, asset.bytes).catch(() =>
                loadPdfPagesFallback(asset.id, asset.bytes)
              )
            : [createImagePageRef(asset.id)];
        commitSnapshot(insertPagesAt(pages, currentPage, insertedPages), undefined, [asset]);
        escalateTabSecurity(activeTabIdRef.current, check.report);
        notify(`Inserted ${res.file.name} after Page ${currentPage} (⌘Z to undo)`);
      } else {
        await openSourceAsTab(res.file, null, provenance);
        notify(`Opened ${res.file.name} from Outlook`);
      }
    },
    [
      pages,
      currentPage,
      inspectInsertedPdfAssets,
      commitSnapshot,
      escalateTabSecurity,
      openSourceAsTab,
      notify,
    ]
  );

  const handlePopOutTab = useCallback(
    async (tabId: string) => {
      const tab = tabsRef.current.find((t) => t.id === tabId);
      if (!tab || !window.clearPdf) return;
      try {
        let bytes: Uint8Array;
        const singleSource =
          !tab.isDirty && tab.sources.size === 1
            ? Array.from(tab.sources.values())[0]
            : null;
        if (singleSource && singleSource.kind === "pdf") {
          bytes = singleSource.bytes;
        } else {
          bytes = await buildPdfBytes(tab.sources, tab.pages, {
            flatten: flattenOnSave,
            rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
          });
        }
        await window.clearPdf.openNewWindow({
          name: tab.documentName,
          path: tab.documentPath || "",
          bytes,
        });
        closeTabDirect(tabId);
      } catch (err) {
        notify(err instanceof Error ? err.message : "Could not pop out window.", true);
      }
    },
    [flattenOnSave, closeTabDirect, notify]
  );

  const handleNewWindow = useCallback(() => {
    void window.clearPdf?.openNewWindow();
  }, []);

  // Helper to convert PageSourceFileResult or File into SourceAsset + PageRef[]
  const assetsToPages = useCallback(async (newAssets: SourceAsset[]): Promise<PageRef[]> => {
    const out: PageRef[] = [];
    for (const asset of newAssets) {
      if (asset.kind === "pdf") {
        let p: PageRef[];
        try {
          p = await loadPdfPages(asset.id, asset.bytes);
        } catch {
          p = await loadPdfPagesFallback(asset.id, asset.bytes);
        }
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
      const check = inspectInsertedPdfAssets([srcAsset], { sourceLabel: "Local File" });
      if (check.blockedError) {
        notify(check.blockedError, true);
        return;
      }
      const replacement = await assetsToPages([srcAsset]);
      if (replacement.length === 0) return;
      const updated = replacePageAt(pages, pageIndex, replacement, f.kind === "image");
      commitSnapshot(updated, undefined, [srcAsset]);
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      notify(`Replaced Page ${pageIndex + 1} with ${f.name}`);
    },
    [pages, assetsToPages, inspectInsertedPdfAssets, commitSnapshot, escalateTabSecurity, notify]
  );

  const handleInsertAt = useCallback(
    async (insertIndex: number) => {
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
      const check = inspectInsertedPdfAssets(newAssets, { sourceLabel: "Local File" });
      if (check.blockedError) {
        notify(check.blockedError, true);
        return;
      }
      const inserted = await assetsToPages(newAssets);
      if (inserted.length === 0) return;
      const clampedIdx = Math.max(0, Math.min(insertIndex, pages.length));
      const updated = insertPagesAt(pages, clampedIdx, inserted);
      commitSnapshot(updated, undefined, newAssets);
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      const locationText =
        clampedIdx === 0
          ? "before Page 1"
          : clampedIdx >= pages.length
            ? "at end of document"
            : `between Page ${clampedIdx} & ${clampedIdx + 1}`;
      notify(`Inserted ${inserted.length} page(s) ${locationText} (⌘Z to undo)`);
    },
    [pages, assetsToPages, commitSnapshot, notify]
  );

  const handleInsertAfter = useCallback(
    (afterIndex: number) => void handleInsertAt(afterIndex + 1),
    [handleInsertAt]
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
      commitSnapshot(nextPages, nextCuts, undefined, { selectedPageIds: new Set() });
      notify(`Removed ${ids.size} page(s) (⌘Z to undo)`);
    },
    [pages, cutAfterIndices, commitSnapshot, notify]
  );

  const applyMovedPageOrder = useCallback(
    (nextPages: PageRef[], idsMoved: Set<string>) => {
      if (
        nextPages.length === pages.length &&
        nextPages.every((p, idx) => p.id === pages[idx]?.id)
      ) {
        return;
      }
      const firstMovedIdx = nextPages.findIndex((p) => idsMoved.has(p.id));
      const newOneBasedPos = firstMovedIdx >= 0 ? firstMovedIdx + 1 : currentPage;
      commitSnapshot(nextPages, undefined, undefined, { currentPage: newOneBasedPos });
      setScrollToPageSignal({ pageNumber: newOneBasedPos, seq: Date.now() });
      notify(
        `Moved ${idsMoved.size > 1 ? `${idsMoved.size} pages` : "page"} to Page ${newOneBasedPos} (⌘Z to undo)`
      );
    },
    [pages, currentPage, commitSnapshot, notify]
  );

  const handleMovePagesToPosition = useCallback(
    (ids: Set<string>, targetOneBasedPos: number) => {
      applyMovedPageOrder(movePagesToPosition(pages, ids, targetOneBasedPos), ids);
    },
    [pages, applyMovedPageOrder]
  );

  const handleMovePagesToGap = useCallback(
    (ids: Set<string>, gapIndex: number) => {
      applyMovedPageOrder(movePagesToGap(pages, ids, gapIndex), ids);
    },
    [pages, applyMovedPageOrder]
  );

  const handleDropTabAtGap = useCallback(
    (sourceTabId: string, gapIndex: number) => {
      const sourceTab = tabsRef.current.find((t) => t.id === sourceTabId);
      const targetTab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      if (!sourceTab || !targetTab || sourceTab.id === targetTab.id) return;
      const { clonedSources, clonedPages } = cloneTabPagesForInsert(sourceTab);
      if (clonedPages.length === 0) return;
      const clampedGap = Math.max(0, Math.min(gapIndex, targetTab.pages.length));
      const updated = insertPagesAt(targetTab.pages, clampedGap, clonedPages);
      commitSnapshot(updated, undefined, clonedSources, { showThumbnails: true });
      notify(
        `${formatInterPageGapLabel(
          clampedGap,
          targetTab.pages.length,
          `Inserted ${clonedPages.length} page(s) from ${sourceTab.documentName}`
        )} (⌘Z to undo)`
      );
    },
    [commitSnapshot, notify]
  );

  const handleToggleCut = useCallback(
    (afterIndex: number) => {
      updateActiveTab((tab) => ({
        ...tab,
        cutAfterIndices: tab.cutAfterIndices.includes(afterIndex)
          ? tab.cutAfterIndices.filter((x) => x !== afterIndex)
          : [...tab.cutAfterIndices, afterIndex].sort((a, b) => a - b),
      }));
    },
    [updateActiveTab]
  );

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
      const selectedNums = pages
        .map((p, idx) => (selectedPageIds.has(p.id) ? idx + 1 : 0))
        .filter((n) => n > 0);
      const subset = selectPagesByOneBasedNumbers(pages, selectedNums);
      const bytes = await buildPdfBytes(sources, subset, {
        flatten: flattenOnSave,
        rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(sources, p, 2.0),
      });
      const suggested = buildSuggestedPagesFilename(documentName, selectedNums, pages.length);
      const res = await window.clearPdf.savePdfAs(bytes, suggested);
      if (res.ok) {
        notify(`Extracted ${subset.length} page(s) to ${res.name || suggested}`);
      } else if (res.error) {
        notify(res.error, true);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Extract failed", true);
    }
  }, [selectedPageIds, pages, sources, flattenOnSave, documentName, notify]);

  const handleSavePagesAsPdf = useCallback(
    async ({ pageNumbers, openInNewTab }: { pageNumbers: number[]; openInNewTab: boolean }) => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!window.clearPdf || !tab || tab.pages.length === 0) return;
      const subset = selectPagesByOneBasedNumbers(tab.pages, pageNumbers);
      if (subset.length === 0) {
        setSavePagesError("No valid pages selected.");
        return;
      }
      setIsSavingPages(true);
      setSavePagesError(null);
      try {
        const bytes = await buildPdfBytes(tab.sources, subset, {
          flatten: flattenOnSave,
          rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
        });
        const suggested = buildSuggestedPagesFilename(tab.documentName, pageNumbers, tab.pages.length);
        const res = await window.clearPdf.savePdfAs(bytes, suggested);
        if (res.ok && res.path) {
          const finalName = res.name || suggested;
          setShowSavePagesModal(false);
          setShowPrintModal(false);
          notify(`Saved ${subset.length} page(s) to ${finalName}`);
          if (openInNewTab) {
            await openSourceAsTab(
              {
                name: finalName,
                path: res.path,
                bytes,
                kind: "pdf",
                mimeType: "application/pdf",
              },
              null,
              { sourceLabel: "Local File" }
            );
          }
        } else if (!res.canceled) {
          const msg = res.error || "Could not save PDF.";
          setSavePagesError(msg);
          notify(msg, true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not save PDF.";
        setSavePagesError(msg);
        notify(msg, true);
      } finally {
        setIsSavingPages(false);
      }
    },
    [flattenOnSave, openSourceAsTab, notify]
  );

  const handleSavePagesToEfolder = useCallback(
    async (pageNumbers: number[]) => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!tab || tab.pages.length === 0) return;
      const subset = selectPagesByOneBasedNumbers(tab.pages, pageNumbers);
      if (subset.length === 0) {
        setSavePagesError("No valid pages selected.");
        return;
      }
      setIsSavingPages(true);
      setSavePagesError(null);
      try {
        const bytes = await buildPdfBytes(tab.sources, subset, {
          flatten: flattenOnSave,
          rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(tab.sources, p, 2.0),
        });
        const suggested = buildSuggestedPagesFilename(tab.documentName, pageNumbers, tab.pages.length);
        setPendingCompressedUploadBytes(bytes);
        setPendingUploadName(suggested);
        setShowSavePagesModal(false);
        setShowSaveToEfolderModal(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not prepare pages for eFolder.";
        setSavePagesError(msg);
        notify(msg, true);
      } finally {
        setIsSavingPages(false);
      }
    },
    [flattenOnSave, notify]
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
      updateActiveTab((tab) => ({
        ...tab,
        pages: tab.pages.map((p) =>
          p.id === pageId
            ? {
                ...p,
                annotations: p.annotations.map((a) => (a.id === annId ? { ...a, ...patch } : a)),
              }
            : p
        ),
        isDirty: true,
      }));
    },
    [updateActiveTab]
  );

  const handleDeleteAnnotation = useCallback(
    (pageId: string, annId: string) => {
      const nextPages = pages.map((p) =>
        p.id === pageId
          ? { ...p, annotations: p.annotations.filter((a) => a.id !== annId) }
          : p
      );
      setSelectedAnnId((prev) => (prev === annId ? null : prev));
      commitSnapshot(nextPages);
    },
    [pages, commitSnapshot]
  );

  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [hasTextSelection, setHasTextSelection] = useState(false);
  const copiedAnnotationRef = useRef<CopiedAnnotationEntry | null>(null);
  const modKeyLabel =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? "⌘"
      : "Ctrl+";

  useEffect(() => {
    setSelectedAnnId(null);
  }, [activeTabId]);

  useEffect(() => {
    const syncSelectionState = () => {
      const activeEl = document.activeElement;
      let inputSel = false;
      if (activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement) {
        inputSel = (activeEl.selectionEnd ?? 0) > (activeEl.selectionStart ?? 0);
      }
      const domSel = (window.getSelection()?.toString() ?? "").trim().length > 0;
      const hasSel = inputSel || domSel;
      setHasTextSelection(hasSel);
      window.clearPdf?.setClipboardContextState?.({
        canCopy: hasSel || Boolean(selectedAnnId),
        canCut: inputSel || Boolean(selectedAnnId),
      });
    };
    syncSelectionState();
    document.addEventListener("selectionchange", syncSelectionState);
    return () => document.removeEventListener("selectionchange", syncSelectionState);
  }, [selectedAnnId]);

  const readOsClipboardPayload = useCallback(async (): Promise<ClipboardSnapshotPayload> => {
    try {
      if (window.clearPdf?.readClipboardPayload) {
        return await window.clearPdf.readClipboardPayload();
      }
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        return { text };
      }
    } catch {
      // Clipboard read may fail in restricted browser contexts
    }
    return { text: "" };
  }, []);

  const writeClipboardTextSafe = useCallback(async (text: string) => {
    try {
      if (window.clearPdf?.writeClipboardText) {
        await window.clearPdf.writeClipboardText(text);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // Non-fatal if OS clipboard write is unavailable
    }
  }, []);

  const handleCopyAnnotation = useCallback(
    async (pageId: string, ann: PageAnnotation, silent = false) => {
      const osPayload = await readOsClipboardPayload();
      let osFingerprintAtCopy = getClipboardFingerprint(osPayload);

      if (ann.text && ann.text.trim().length > 0) {
        await writeClipboardTextSafe(ann.text);
        osFingerprintAtCopy = getClipboardFingerprint({ text: ann.text });
      }

      copiedAnnotationRef.current = {
        annotation: { ...ann },
        sourcePageId: pageId,
        osFingerprintAtCopy,
      };
      if (!silent) {
        const label =
          ann.kind === "signature"
            ? "signature"
            : ann.kind === "text"
              ? "text box"
              : ann.kind;
        notify(`Copied ${label} — press ${modKeyLabel}V to paste onto any page.`);
      }
    },
    [readOsClipboardPayload, writeClipboardTextSafe, modKeyLabel, notify]
  );

  const handleCopySmart = useCallback(
    async (manualFromToolbar = false) => {
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement
      ) {
        const start = activeEl.selectionStart ?? 0;
        const end = activeEl.selectionEnd ?? 0;
        if (manualFromToolbar && end > start) {
          const slice = activeEl.value.slice(start, end);
          await writeClipboardTextSafe(slice);
          copiedAnnotationRef.current = null;
          notify(`Copied selected text (${slice.length} chars) — press ${modKeyLabel}V to paste.`);
        }
        return;
      }
      if (
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "SELECT" || activeEl.isContentEditable)
      ) {
        return;
      }

      const selText = window.getSelection()?.toString() ?? "";
      if (selText.trim().length > 0) {
        await writeClipboardTextSafe(selText);
        copiedAnnotationRef.current = null;
        notify(`Copied selected text (${selText.trim().length} chars) — press ${modKeyLabel}V to paste.`);
        return;
      }

      if (selectedAnnId) {
        for (const p of pages) {
          const match = p.annotations.find((a) => a.id === selectedAnnId);
          if (match) {
            await handleCopyAnnotation(p.id, match);
            return;
          }
        }
      }

      if (manualFromToolbar) {
        notify("Highlight PDF text or click a markup first to copy.", true);
      }
    },
    [selectedAnnId, pages, handleCopyAnnotation, writeClipboardTextSafe, modKeyLabel, notify]
  );

  const handleCutSmart = useCallback(
    async (manualFromToolbar = false) => {
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement
      ) {
        const start = activeEl.selectionStart ?? 0;
        const end = activeEl.selectionEnd ?? 0;
        if (manualFromToolbar && end > start) {
          const slice = activeEl.value.slice(start, end);
          await writeClipboardTextSafe(slice);
          copiedAnnotationRef.current = null;
          const nativeSetter = Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(activeEl),
            "value"
          )?.set;
          const nextValue = activeEl.value.slice(0, start) + activeEl.value.slice(end);
          if (nativeSetter) {
            nativeSetter.call(activeEl, nextValue);
          } else {
            activeEl.value = nextValue;
          }
          activeEl.setSelectionRange(start, start);
          activeEl.dispatchEvent(new Event("input", { bubbles: true }));
          notify(`Cut text — press ${modKeyLabel}V to paste.`);
        }
        return;
      }
      if (
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "SELECT" || activeEl.isContentEditable)
      ) {
        return;
      }

      if (selectedAnnId) {
        for (const p of pages) {
          const match = p.annotations.find((a) => a.id === selectedAnnId);
          if (match) {
            await handleCopyAnnotation(p.id, match, true);
            handleDeleteAnnotation(p.id, match.id);
            setSelectedAnnId(null);
            const label =
              match.kind === "signature"
                ? "signature"
                : match.kind === "text"
                  ? "text box"
                  : match.kind;
            notify(`Cut ${label} — press ${modKeyLabel}V to paste.`);
            return;
          }
        }
      }

      if (manualFromToolbar) {
        notify("Select a markup or editable text first to cut.", true);
      }
    },
    [
      selectedAnnId,
      pages,
      handleCopyAnnotation,
      handleDeleteAnnotation,
      writeClipboardTextSafe,
      modKeyLabel,
      notify,
    ]
  );

  const handlePasteSmart = useCallback(
    async (forceOntoPage = false) => {
      const activeEl = document.activeElement;
      const isEditable =
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable);

      if (!forceOntoPage && isEditable) {
        await window.clearPdf?.pasteNative?.();
        return;
      }

      if (pages.length === 0) {
        notify("Open a PDF first before pasting onto a page.", true);
        return;
      }

      const targetIdx = Math.max(0, Math.min(currentPage - 1, pages.length - 1));
      const targetPage = pages[targetIdx];
      if (!targetPage) return;

      const osPayload = await readOsClipboardPayload();

      if (shouldPasteInternalAnnotation(copiedAnnotationRef.current, osPayload)) {
        const entry = copiedAnnotationRef.current!;
        const samePage = entry.sourcePageId === targetPage.id;
        const pasted = cloneAnnotationForPaste(entry.annotation, samePage);
        copiedAnnotationRef.current = {
          ...entry,
          annotation: pasted,
          sourcePageId: targetPage.id,
        };
        handleAddAnnotation(targetPage.id, pasted);
        setSelectedAnnId(pasted.id);
        setActiveTool("select");
        notify(`Pasted ${pasted.kind} onto page ${targetIdx + 1} (${modKeyLabel}Z to undo)`);
        return;
      }

      copiedAnnotationRef.current = null;
      const pageRatio =
        targetPage.rotationDelta % 180 === 90
          ? { w: targetPage.heightPt, h: targetPage.widthPt }
          : { w: targetPage.widthPt, h: targetPage.heightPt };
      const external = resolveExternalClipboardAction(osPayload, pageRatio.w, pageRatio.h);
      if (!external) {
        notify("Clipboard is empty — copy text, an image, or a markup first.", true);
        return;
      }

      handleAddAnnotation(targetPage.id, external.annotation);
      setSelectedAnnId(external.annotation.id);
      setActiveTool("select");
      notify(
        external.kind === "text"
          ? `Pasted text box onto page ${targetIdx + 1} (${modKeyLabel}Z to undo)`
          : `Pasted image onto page ${targetIdx + 1} (${modKeyLabel}Z to undo)`
      );
    },
    [pages, currentPage, readOsClipboardPayload, handleAddAnnotation, modKeyLabel, notify]
  );

  // Menu commands from Electron native menu
  useEffect(() => {
    if (!window.clearPdf) return;
    return window.clearPdf.onMenuCommand((cmd) => {
      switch (cmd) {
        case "open":
          handleOpenDialog();
          break;
        case "close-tab": {
          const curId = activeTabIdRef.current;
          if (curId) {
            handleCloseTab(curId);
          } else {
            window.clearPdf?.closeCurrentWindow();
          }
          break;
        }
        case "next-tab": {
          const nextIdVal = cycleActiveTab(tabsRef.current, activeTabIdRef.current, 1);
          if (nextIdVal) handleSelectTab(nextIdVal);
          break;
        }
        case "prev-tab": {
          const prevIdVal = cycleActiveTab(tabsRef.current, activeTabIdRef.current, -1);
          if (prevIdVal) handleSelectTab(prevIdVal);
          break;
        }
        case "save":
          handleSave();
          break;
        case "save-as":
          handleSaveAs();
          break;
        case "save-pages":
          if (tabsRef.current.length === 0) {
            notify("Open a PDF first before saving selected pages.", true);
          } else {
            setSavePagesError(null);
            setShowSavePagesModal(true);
          }
          break;
        case "save-encompass":
          if (tabsRef.current.length === 0) {
            notify("Open a PDF first before saving to Encompass eFolder.", true);
          } else {
            setPendingCompressedUploadBytes(null);
            setShowSaveToEfolderModal(true);
          }
          break;
        case "toggle-encompass":
          setShowOutlookDrawer(false);
          setEncompassTab("browse");
          setShowEncompass((v) => !v);
          break;
        case "toggle-outlook":
          setShowEncompass(false);
          setShowOutlookDrawer((v) => !v);
          break;
        case "encompass-settings":
          setShowOutlookDrawer(false);
          setEncompassTab("settings");
          setShowEncompass(true);
          break;
        case "email":
          handleEmail();
          break;
        case "send-esign":
          void handleSendToESign();
          break;
        case "print":
          void handlePrint();
          break;
        case "undo":
          handleUndo();
          break;
        case "redo":
          handleRedo();
          break;
        case "fit-width":
          handleFitWidth();
          break;
        case "zoom-in":
          handleZoomIn();
          break;
        case "zoom-out":
          handleZoomOut();
          break;
        case "toggle-thumbnails":
          updateActiveTab((tab) => ({ ...tab, showThumbnails: !tab.showThumbnails }));
          break;
        case "replace-page":
          if (pages.length > 0) handleReplacePageAt(currentPage - 1);
          break;
        case "insert-pages":
          if (pages.length > 0) handleInsertAfter(currentPage - 1);
          break;
        case "open-assemble":
          if (pages.length > 0) {
            setAssembleInitialAsset(null);
            setAssembleInitialTab(null);
            setShowAssembleModal(true);
          }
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
        case "open-ai":
          setShowAiBar((v) => !v);
          break;
        case "ai-signature-audit":
          void runSignatureAuditFlow(false);
          break;
        case "ai-settings":
          setShowAiSettingsModal(true);
          break;
        case "cut-smart":
          void handleCutSmart();
          break;
        case "copy-smart":
          void handleCopySmart();
          break;
        case "paste-smart":
          void handlePasteSmart(false);
          break;
        case "paste-onto-page":
          void handlePasteSmart(true);
          break;
      }
    });
  }, [
    handleOpenDialog,
    handleCloseTab,
    handleSelectTab,
    handleSave,
    handleSaveAs,
    handleEmail,
    handleSendToESign,
    handlePrint,
    handleUndo,
    handleRedo,
    handleCutSmart,
    handleCopySmart,
    handlePasteSmart,
    updateActiveTab,
    pages.length,
    currentPage,
    handleReplacePageAt,
    handleInsertAfter,
    runSignatureAuditFlow,
  ]);

  // Keyboard shortcuts for Command Bar (⌘K), switching open tabs (⌘1..⌘9), and Esc closing Grid View
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "Escape" && showPageGrid && tag !== "INPUT" && tag !== "TEXTAREA") {
        setShowPageGrid(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowAiBar((v) => !v);
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!window.clearPdf) {
        const lower = e.key.toLowerCase();
        if (lower === "c") {
          void handleCopySmart();
          return;
        }
        if (lower === "v") {
          e.preventDefault();
          void handlePasteSmart(false);
          return;
        }
      }
      const num = parseInt(e.key, 10);
      if (!Number.isNaN(num) && num >= 1 && num <= 9) {
        const target = tabsRef.current[num - 1];
        if (target) {
          e.preventDefault();
          handleSelectTab(target.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSelectTab, showPageGrid, handleCopySmart, handlePasteSmart]);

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
        updateActiveTab((tab) => ({ ...tab, selectedPageIds: next }));
      } else if (e.metaKey || e.ctrlKey) {
        const next = new Set(selectedPageIds);
        if (next.has(page.id)) next.delete(page.id);
        else next.add(page.id);
        updateActiveTab((tab) => ({ ...tab, selectedPageIds: next }));
        lastClickedIndexRef.current = index;
      } else {
        updateActiveTab((tab) => ({ ...tab, selectedPageIds: new Set([page.id]) }));
        lastClickedIndexRef.current = index;
      }
    },
    [pages, selectedPageIds, updateActiveTab]
  );

  const convertRawToSource = useCallback(
    async (name: string, bytes: Uint8Array): Promise<PageSourceFileResult | null> => {
      if (window.clearPdf?.convertFileBytes) {
        const res = await window.clearPdf.convertFileBytes(name, bytes);
        if (!res.ok || !res.file) {
          notify(res.error || `Could not convert ${name}`, true);
          return null;
        }
        return res.file;
      }
      const lower = name.toLowerCase();
      if (lower.endsWith(".pdf")) {
        return { name, path: "", kind: "pdf", mimeType: "application/pdf", bytes };
      }
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
        return {
          name,
          path: "",
          kind: "image",
          mimeType: lower.endsWith(".png") ? "image/png" : "image/jpeg",
          bytes,
        };
      }
      notify(`Unsupported file type: ${name}`, true);
      return null;
    },
    [notify]
  );

  const openDroppedAssets = useCallback(
    async (droppedAssets: SourceAsset[]) => {
      const pdfAssets = droppedAssets.filter((a) => a.kind === "pdf");
      const imgAssets = droppedAssets.filter((a) => a.kind === "image");
      for (const pdf of pdfAssets) {
        const savePath =
          pdf.filePath && pdf.filePath.toLowerCase().endsWith(".pdf") ? pdf.filePath : null;
        await openPdfBytes(pdf.bytes, pdf.name, savePath, null, { sourceLabel: "Dropped File" });
        if (pdf.filePath) {
          void window.clearPdf?.recents?.add(pdf.filePath);
        }
      }
      if (imgAssets.length > 0) {
        const allPages = await assetsToPages(imgAssets);
        const map = new Map<string, SourceAsset>();
        for (const a of imgAssets) {
          map.set(a.id, a);
          if (a.filePath) {
            void window.clearPdf?.recents?.add(a.filePath);
          }
        }
        const newTab = createDocumentTab({
          id: nextId("tab"),
          sources: map,
          pages: allPages,
          documentName: imgAssets[0].name.replace(/\.[^.]+$/, "") + ".pdf",
          documentPath: null,
          activeLoan: null,
          isDirty: true,
        });
        const nextState = upsertOpenedTab(tabsRef.current, newTab);
        tabsRef.current = nextState.tabs;
        activeTabIdRef.current = nextState.activeTabId;
        setTabs(nextState.tabs);
        setActiveTabId(nextState.activeTabId);
      }
    },
    [openPdfBytes, assetsToPages]
  );

  const handleDropFilesAtGap = useCallback(
    async (fileList: FileList, gapIndex: number) => {
      if (pages.length === 0) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;
      const needsConversion = files.some((f) => !f.name.toLowerCase().endsWith(".pdf"));
      if (needsConversion) {
        notify(`Converting ${files.length === 1 ? files[0].name : `${files.length} files`} to PDF…`);
      }

      const newAssets: SourceAsset[] = [];
      for (const file of files) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const converted = await convertRawToSource(file.name, buf);
        if (!converted) continue;
        newAssets.push({
          id: nextId("src"),
          kind: converted.kind,
          name: converted.name,
          bytes: converted.bytes,
          mimeType: converted.mimeType,
        });
      }
      if (newAssets.length === 0) return;

      const check = inspectInsertedPdfAssets(newAssets, { sourceLabel: "Dropped File" });
      if (check.blockedError) {
        notify(check.blockedError, true);
        return;
      }

      const inserted = await assetsToPages(newAssets);
      if (inserted.length === 0) return;
      const clampedGap = Math.max(0, Math.min(gapIndex, pages.length));
      const updated = insertPagesAt(pages, clampedGap, inserted);
      commitSnapshot(updated, undefined, newAssets);
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      notify(
        `${formatInterPageGapLabel(
          clampedGap,
          pages.length,
          `Inserted ${inserted.length} page(s)`
        )} (⌘Z to undo)`
      );
    },
    [pages, convertRawToSource, assetsToPages, commitSnapshot, notify]
  );

  // Drag & drop PDF / Word / HEIC / Image handling
  const handleDroppedFiles = useCallback(
    async (fileList: FileList) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const needsConversion = files.some((f) => !f.name.toLowerCase().endsWith(".pdf"));
      if (needsConversion) {
        notify(`Converting ${files.length === 1 ? files[0].name : `${files.length} files`} to PDF…`);
      }

      const newAssets: SourceAsset[] = [];
      for (const file of files) {
        const droppedPath = window.clearPdf?.getPathForFile?.(file) || "";
        const buf = new Uint8Array(await file.arrayBuffer());
        const converted = await convertRawToSource(file.name, buf);
        if (!converted) continue;
        newAssets.push({
          id: nextId("src"),
          kind: converted.kind,
          name: converted.name,
          bytes: converted.bytes,
          mimeType: converted.mimeType,
          filePath: droppedPath || undefined,
        });
      }
      if (newAssets.length === 0) return;

      if (tabsRef.current.length === 0) {
        await openDroppedAssets(newAssets);
      } else {
        setPendingDropTab(null);
        setPendingDropAssets(newAssets);
      }
    },
    [convertRawToSource, notify, openDroppedAssets]
  );

  const resolvePendingDrop = async (
    mode: "open" | "replace" | "insert-after" | "append" | "cancel"
  ) => {
    const dropped = pendingDropAssets;
    setPendingDropAssets(null);
    if (!dropped || mode === "cancel") return;

    if (mode === "open") {
      await openDroppedAssets(dropped);
      return;
    }

    const check = inspectInsertedPdfAssets(dropped, { sourceLabel: "Dropped File" });
    if (check.blockedError) {
      notify(check.blockedError, true);
      return;
    }

    const addedPages = await assetsToPages(dropped);
    if (mode === "replace") {
      const idx = Math.max(0, currentPage - 1);
      commitSnapshot(
        replacePageAt(pages, idx, addedPages, dropped[0].kind === "image"),
        undefined,
        dropped
      );
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      notify(`Replaced Page ${currentPage}`);
    } else if (mode === "insert-after") {
      commitSnapshot(insertPagesAt(pages, currentPage, addedPages), undefined, dropped);
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      notify(`Inserted ${addedPages.length} page(s) after Page ${currentPage}`);
    } else {
      commitSnapshot(insertPagesAt(pages, pages.length, addedPages), undefined, dropped);
      if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
      notify(`Appended ${addedPages.length} page(s) to end`);
    }
  };

  const handleDroppedTabOnCanvas = useCallback((droppedTabId: string) => {
    const sourceTab = tabsRef.current.find((t) => t.id === droppedTabId);
    const currentId = activeTabIdRef.current;
    if (!sourceTab || !currentId || sourceTab.id === currentId) return;
    setPendingDropAssets(null);
    setPendingDropTab(sourceTab);
  }, []);

  const resolvePendingDropTab = (
    mode: "replace" | "insert-after" | "append" | "pick" | "cancel"
  ) => {
    const sourceTab = pendingDropTab;
    setPendingDropTab(null);
    if (!sourceTab || mode === "cancel") return;

    if (mode === "pick") {
      setAssembleInitialAsset(null);
      setAssembleInitialTab(sourceTab);
      setShowAssembleModal(true);
      return;
    }

    const { clonedSources, clonedPages } = cloneTabPagesForInsert(sourceTab);
    if (clonedPages.length === 0) return;

    if (mode === "replace") {
      const idx = Math.max(0, currentPage - 1);
      commitSnapshot(replacePageAt(pages, idx, clonedPages, false), undefined, clonedSources);
      notify(`Replaced Page ${currentPage} with ${sourceTab.documentName}`);
    } else if (mode === "insert-after") {
      commitSnapshot(insertPagesAt(pages, currentPage, clonedPages), undefined, clonedSources, {
        showThumbnails: true,
      });
      notify(
        `Inserted ${clonedPages.length} page(s) from ${sourceTab.documentName} after Page ${currentPage}`
      );
    } else {
      commitSnapshot(insertPagesAt(pages, pages.length, clonedPages), undefined, clonedSources, {
        showThumbnails: true,
      });
      notify(`Appended ${clonedPages.length} page(s) from ${sourceTab.documentName}`);
    }
  };

  const applyCompressedBytes = useCallback(
    async (bytes: Uint8Array) => {
      const tab = activeTabIdRef.current
        ? tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        : null;
      if (!tab) return;
      for (const oldSrcId of tab.sources.keys()) {
        clearPdfRenderCache(oldSrcId);
      }
      const srcId = nextId("src");
      const asset: SourceAsset = {
        id: srcId,
        kind: "pdf",
        name: tab.documentName,
        bytes,
        mimeType: "application/pdf",
      };
      const loaded = await loadPdfPages(srcId, bytes);
      updateTabById(tab.id, (cur) => ({
        ...cur,
        sources: new Map([[srcId, asset]]),
        undoStack: [
          ...cur.undoStack.slice(-39),
          { pages: cur.pages, cutAfterIndices: cur.cutAfterIndices },
        ],
        redoStack: [],
        pages: loaded,
        cutAfterIndices: [],
        isDirty: true,
      }));
      notify(`Applied compressed PDF (${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
    },
    [updateTabById, notify]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#f6f1e8] text-[#1c1915] overflow-hidden">
      <TopBar
        hasDocument={pages.length > 0}
        documentName={documentName}
        isDirty={isDirty}
        currentPage={currentPage}
        totalPages={pages.length}
        zoomMode={zoomMode}
        zoomPercent={zoomMode === "fit-width" ? effectiveFitScale * 100 : customZoomScale * 100}
        canUndo={undoStack.length > 0}
        undoCount={undoStack.length}
        canRedo={redoStack.length > 0}
        showThumbnails={showThumbnails}
        showPageGrid={showPageGrid}
        showAnnotateBar={showAnnotateBar}
        showEncompass={showEncompass}
        encompassConnected={encompassConnected}
        activeLoan={activeLoan}
        recentFiles={recentFiles}
        onOpen={handleOpenDialog}
        onOpenRecent={handleOpenRecent}
        onClearRecents={handleClearRecents}
        onNewWindow={handleNewWindow}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onSavePages={() => {
          setSavePagesError(null);
          setShowSavePagesModal(true);
        }}
        onJumpToPage={(n) => setScrollToPageSignal({ pageNumber: n, seq: Date.now() })}
        onFitWidth={handleFitWidth}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleThumbnails={() => {
          setShowPageGrid(false);
          updateActiveTab((tab) => ({ ...tab, showThumbnails: !tab.showThumbnails }));
        }}
        onTogglePageGrid={() => setShowPageGrid((v) => !v)}
        onToggleAnnotateBar={() => {
          if (showAnnotateBar) setActiveTool("select");
          setShowAnnotateBar((v) => !v);
        }}
        onOpenScanCleanup={() => setShowScanCleanupModal(true)}
        onOpenCompress={() => setShowCompressModal(true)}
        onOpenAssemble={() => {
          setAssembleInitialAsset(null);
          setAssembleInitialTab(null);
          setShowAssembleModal(true);
        }}
        onToggleEncompass={() => {
          setShowOutlookDrawer(false);
          setEncompassTab("browse");
          setPendingCompressedUploadBytes(null);
          setShowEncompass((v) => !v);
        }}
        onOpenSaveEncompass={() => {
          setPendingCompressedUploadBytes(null);
          setShowSaveToEfolderModal(true);
        }}
        onEmail={handleEmail}
        onPrint={() => void handlePrint()}
        isPrinting={isPrinting}
        onSendESign={() => void handleSendToESign()}
        isSendingESign={isSendingESign}
        showOutlook={showOutlookDrawer}
        outlookConnected={outlookStatus.connected}
        onToggleOutlook={() => {
          setShowEncompass(false);
          setShowOutlookDrawer((v) => !v);
        }}
        aiConfigured={aiStatus.configured}
        showAiBar={showAiBar}
        liveVoiceActive={liveStatus === "connecting" || liveStatus === "connected"}
        onToggleAiBar={() => setShowAiBar((v) => !v)}
        onToggleLiveVoice={() => void handleToggleLiveVoice()}
        safetyState={topBarSafetyState}
        onOpenSafetyModal={() => setShowSafetyModal(true)}
      />

      <TabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
        onReorderTabs={(fromId, toId) => {
          const next = reorderTabs(tabsRef.current, fromId, toId);
          tabsRef.current = next;
          setTabs(next);
        }}
        onPopOutTab={(id) => void handlePopOutTab(id)}
        onCombineTab={(id) => {
          const target = tabsRef.current.find((t) => t.id === id);
          if (!target) return;
          setAssembleInitialAsset(null);
          setAssembleInitialTab(target);
          setShowAssembleModal(true);
        }}
        onOpenNewTab={handleOpenDialog}
        onOpenNewWindow={handleNewWindow}
        onDroppedFiles={async (fileList) => {
          for (const f of Array.from(fileList)) {
            const lower = f.name.toLowerCase();
            if (lower.endsWith(".pdf") || f.type === "application/pdf") {
              const buf = new Uint8Array(await f.arrayBuffer());
              await openPdfBytes(buf, f.name, null, null, { sourceLabel: "Dropped File" });
            }
          }
        }}
      />

      {activeTab?.securityReport && !isActiveTabQuarantined && (
        <PdfSafetyBanner
          report={activeTab.securityReport}
          settings={safetySettings}
          trustedMatch={activeTrustedMatch}
          sessionApproved={Boolean(activeTab.securityApproved)}
          dismissed={Boolean(activeTab.securityBannerDismissed)}
          isDisarming={isDisarming}
          disarmProgress={disarmProgress}
          onDisarm={() => void handleDisarmActiveTab()}
          onTrustSenderEmail={(email) => {
            const res = addTrustedEntry(safetySettings, email);
            updateSafetySettings(res.settings);
            notify(`Added ${email} to Trusted Senders`);
          }}
          onOpenSafetyModal={() => setShowSafetyModal(true)}
          onDismiss={() =>
            updateActiveTab((tab) => ({ ...tab, securityBannerDismissed: true }))
          }
        />
      )}

      {/* Auto-update banner */}
      {updateStatus &&
        (updateStatus.state === "available" ||
          updateStatus.state === "downloading" ||
          updateStatus.state === "downloaded") &&
        updateStatus.version !== dismissedUpdateVersion && (
          <div className="shrink-0 bg-[#2f5d50] border-b border-[#c4a265] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#fffaf3]">
            <div className="flex items-center gap-3">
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
                  <div className="w-28 h-1.5 bg-[#1b3a31] overflow-hidden border border-[#c4a265]/40">
                    <div
                      className="h-full bg-[#c4a265] transition-all"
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
                  className="px-2.5 py-1 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265]/50 text-[#fffaf3] font-medium cursor-pointer"
                >
                  {updateStatus.manualOnly
                    ? /\.exe($|\?)/i.test(updateStatus.downloadUrl || "")
                      ? "Download Installer (.exe)"
                      : /\.(dmg|zip)($|\?)/i.test(updateStatus.downloadUrl || "")
                        ? "Download Installer (.dmg)"
                        : "Open Release Download"
                    : "Download Update"}
                </button>
              )}
              {updateStatus.state === "downloaded" && (
                <button
                  onClick={() => window.clearPdf?.updater.installUpdate()}
                  className="px-2.5 py-1 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265]/50 text-[#fffaf3] font-medium cursor-pointer"
                >
                  Restart &amp; Install
                </button>
              )}
              {updateStatus.state !== "downloading" && (
                <button
                  onClick={() => setDismissedUpdateVersion(updateStatus.version ?? "dismissed")}
                  className="px-2 py-1 text-[#d8e8e2] hover:text-[#fffaf3] cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

      {/* Dropped file choice bar */}
      {pendingDropAssets && (
        <div className="shrink-0 bg-[#ede6d9] border-b border-[#cfc4b3] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1c1915]">
          <span>
            Dropped <strong className="font-semibold">{pendingDropAssets[0].name}</strong>
            {pendingDropAssets.length > 1 ? ` (+${pendingDropAssets.length - 1} more)` : ""}:
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => resolvePendingDrop("replace")}
              className="px-2.5 py-1 bg-[#a67c3d] hover:bg-[#85602e] text-[#fffaf3] font-medium cursor-pointer"
            >
              Replace Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDrop("insert-after")}
              className="px-2.5 py-1 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] font-medium cursor-pointer"
            >
              Insert After Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDrop("append")}
              className="px-2.5 py-1 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] font-medium cursor-pointer"
            >
              Append to End
            </button>
            <button
              onClick={() => resolvePendingDrop("open")}
              className="px-2.5 py-1 bg-[#2f5d50] hover:bg-[#244a3f] text-[#fffaf3] font-medium cursor-pointer"
            >
              Open in New Tab
            </button>
            <button
              onClick={() => resolvePendingDrop("cancel")}
              className="px-2.5 py-1 text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Dropped document tab choice bar */}
      {pendingDropTab && (
        <div className="shrink-0 bg-[#ede6d9] border-b border-[#c4a265] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1c1915]">
          <span>
            Combine <strong className="font-semibold">{pendingDropTab.documentName}</strong> (
            {pendingDropTab.pages.length}p) into{" "}
            <strong className="font-semibold">{documentName}</strong>:
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => resolvePendingDropTab("replace")}
              className="px-2.5 py-1 bg-[#a67c3d] hover:bg-[#85602e] text-[#fffaf3] font-medium cursor-pointer"
            >
              Replace Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDropTab("insert-after")}
              className="px-2.5 py-1 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] font-medium cursor-pointer"
            >
              Insert All After Page {currentPage}
            </button>
            <button
              onClick={() => resolvePendingDropTab("append")}
              className="px-2.5 py-1 bg-[#2f5d50] hover:bg-[#244a3f] text-[#fffaf3] font-medium cursor-pointer"
            >
              Append to End
            </button>
            <button
              onClick={() => resolvePendingDropTab("pick")}
              className="px-2.5 py-1 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] font-medium cursor-pointer"
            >
              Pick Specific Pages…
            </button>
            <button
              onClick={() => resolvePendingDropTab("cancel")}
              className="px-2.5 py-1 text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {isActiveTabQuarantined && activeTab?.securityReport ? (
          <PdfQuarantineOverlay
            documentName={activeTab.documentName}
            report={activeTab.securityReport}
            isDisarming={isDisarming}
            disarmProgress={disarmProgress}
            onDisarm={() => void handleDisarmActiveTab()}
            onTrustSenderEmail={(email) => {
              const res = addTrustedEntry(safetySettings, email);
              updateSafetySettings(res.settings);
              notify(`Trusted ${email}`);
            }}
            onTrustSenderDomain={(domain) => {
              const res = addTrustedEntry(safetySettings, domain);
              updateSafetySettings(res.settings);
              notify(`Trusted @${domain}`);
            }}
            onApproveOnce={() =>
              updateActiveTab((tab) => ({
                ...tab,
                securityApproved: true,
                securityBannerDismissed: false,
              }))
            }
            onOpenSafetyModal={() => setShowSafetyModal(true)}
            onCloseDocument={() => {
              if (activeTab) closeTabDirect(activeTab.id);
            }}
          />
        ) : pages.length > 0 && showPageGrid ? (
          <PageGridView
            pages={pages}
            sources={sources}
            currentPageIndex={currentPage - 1}
            selectedPageIds={selectedPageIds}
            cutAfterIndices={cutAfterIndices}
            onSelectPage={handleSelectThumbnail}
            onSelectAll={() =>
              updateActiveTab((tab) => ({
                ...tab,
                selectedPageIds: new Set(tab.pages.map((p) => p.id)),
              }))
            }
            onClearSelection={() =>
              updateActiveTab((tab) => ({ ...tab, selectedPageIds: new Set() }))
            }
            onReplacePage={handleReplacePageAt}
            onInsertAt={handleInsertAt}
            onRotatePages={handleRotatePages}
            onDeletePages={handleDeletePages}
            onMovePagesToPosition={handleMovePagesToPosition}
            onMovePagesToGap={handleMovePagesToGap}
            onDropFilesAtGap={(files, gapIndex) => void handleDropFilesAtGap(files, gapIndex)}
            onDropTabAtGap={handleDropTabAtGap}
            onSplitNow={handleSplitNow}
            onExtractSelected={handleExtractSelected}
            onOpenSavePages={() => {
              setSavePagesError(null);
              setShowSavePagesModal(true);
            }}
            onJumpAndClose={(pg) => {
              setShowPageGrid(false);
              updateActiveTab((tab) => ({ ...tab, currentPage: pg }));
              window.setTimeout(() => {
                setScrollToPageSignal({ pageNumber: pg, seq: Date.now() });
              }, 30);
            }}
            onClose={() => setShowPageGrid(false)}
          />
        ) : (
          <>
            {pages.length > 0 && showThumbnails && (
              <ThumbnailRail
                pages={pages}
                sources={sources}
                currentPageIndex={currentPage - 1}
                selectedPageIds={selectedPageIds}
                cutAfterIndices={cutAfterIndices}
                onSelectPage={handleSelectThumbnail}
                onReplacePage={handleReplacePageAt}
                onInsertAt={handleInsertAt}
                onRotatePages={handleRotatePages}
                onDeletePages={handleDeletePages}
                onMovePagesToPosition={handleMovePagesToPosition}
                onMovePagesToGap={handleMovePagesToGap}
                onDropFilesAtGap={(files, gapIndex) => void handleDropFilesAtGap(files, gapIndex)}
                onDropTabAtGap={handleDropTabAtGap}
                onToggleCut={handleToggleCut}
                onSplitNow={handleSplitNow}
                onExtractSelected={handleExtractSelected}
                onOpenSavePages={() => {
                  setSavePagesError(null);
                  setShowSavePagesModal(true);
                }}
                onOpenPageGrid={() => setShowPageGrid(true)}
              />
            )}

            <ContinuousViewer
              key={activeTab?.id ?? "empty"}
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
              onCurrentPageChange={(pg) =>
                updateActiveTab((tab) =>
                  tab.currentPage === pg ? tab : { ...tab, currentPage: pg }
                )
              }
              onAddAnnotation={handleAddAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              selectedAnnId={selectedAnnId}
              onSelectAnn={setSelectedAnnId}
              onCopyAnnotation={(pageId, ann) => {
                void handleCopyAnnotation(pageId, ann);
              }}
              canCopySelection={hasTextSelection || Boolean(selectedAnnId)}
              canCutSelection={Boolean(selectedAnnId)}
              onCopySelected={() => {
                void handleCopySmart(true);
              }}
              onCutSelected={() => {
                void handleCutSmart(true);
              }}
              onPasteOntoPage={() => {
                void handlePasteSmart(true);
              }}
              onOpenFile={handleOpenDialog}
              onOpenEncompass={() => {
                setEncompassTab("browse");
                setShowEncompass(true);
              }}
              recentFiles={recentFiles}
              onOpenRecent={handleOpenRecent}
              onClearRecents={handleClearRecents}
              onDroppedFiles={handleDroppedFiles}
              onDroppedTab={handleDroppedTabOnCanvas}
              scrollToPageSignal={scrollToPageSignal}
              onZoomChange={handleSetCustomZoom}
              onZoomIn={handleZoomIn}
              onZoomOut={handleZoomOut}
              onFitWidth={handleFitWidth}
              onEffectiveFitScaleChange={setEffectiveFitScale}
              disableLinks={Boolean(activeTab?.securityReport?.disarmed)}
              onJumpToPage={(pg) => {
                updateActiveTab((tab) => ({ ...tab, currentPage: pg }));
                setScrollToPageSignal({ pageNumber: pg, seq: Date.now() });
              }}
              onOpenExternalLink={(link) => void handleOpenExternalLink(link)}
            />
          </>
        )}

        {showEncompass && (
          <EncompassDrawer
            initialTab={encompassTab}
            hasOpenDocument={pages.length > 0}
            documentName={documentName}
            activeLoan={activeLoan}
            pendingCompressedUploadBytes={pendingCompressedUploadBytes}
            onStatusChange={setEncompassConnected}
            onOpenAttachment={async (bytes, filename, loanCtx) => {
              const converted = filename.toLowerCase().endsWith(".pdf")
                ? { name: filename, path: "", kind: "pdf" as const, mimeType: "application/pdf", bytes }
                : await convertRawToSource(filename, bytes);
              if (!converted) return;
              await openSourceAsTab(converted, loanCtx, { sourceLabel: "Encompass" });
              notify(`Opened ${filename} from Encompass`);
            }}
            onAssembleAttachment={async (bytes, filename) => {
              const converted = filename.toLowerCase().endsWith(".pdf")
                ? { name: filename, path: "", kind: "pdf" as const, mimeType: "application/pdf", bytes }
                : await convertRawToSource(filename, bytes);
              if (!converted) return;
              setAssembleInitialTab(null);
              setAssembleInitialAsset({
                id: nextId("src"),
                kind: converted.kind,
                name: converted.name,
                bytes: converted.bytes,
                mimeType: converted.mimeType,
              });
              setShowAssembleModal(true);
            }}
            onBuildUploadBytes={buildEncompassUploadBytes}
            onClose={() => {
              setShowEncompass(false);
              setPendingCompressedUploadBytes(null);
            }}
          />
        )}

        {showOutlookDrawer && (
          <OutlookDrawer
            status={outlookStatus}
            hasOpenDocument={pages.length > 0}
            onStatusChange={setOutlookStatus}
            onOpenAttachment={async (file, provenance) => {
              await openSourceAsTab(file, null, provenance ?? { sourceLabel: "Outlook" });
              notify(`Opened ${file.name} from Outlook`);
            }}
            onInsertAttachment={async (file, provenance) => {
              const asset: SourceAsset = {
                id: nextId("src"),
                kind: file.kind,
                name: file.name,
                bytes: file.bytes,
                mimeType: file.mimeType,
              };
              const check = inspectInsertedPdfAssets([asset], provenance ?? { sourceLabel: "Outlook" });
              if (check.blockedError) {
                notify(check.blockedError, true);
                return;
              }
              const insertedPages = await assetsToPages([asset]);
              if (insertedPages.length === 0) return;
              commitSnapshot(insertPagesAt(pages, currentPage, insertedPages), undefined, [asset]);
              if (activeTabIdRef.current) escalateTabSecurity(activeTabIdRef.current, check.report);
              notify(`Inserted ${file.name} after Page ${currentPage} (⌘Z to undo)`);
            }}
            onClose={() => setShowOutlookDrawer(false)}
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
            setShowSaveToEfolderModal(true);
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
            notify("Cleaned up document pages (⌘Z to undo)");
          }}
          onClose={() => setShowScanCleanupModal(false)}
        />
      )}

      {showAssembleModal && (
        <SideBySideModal
          currentPageNumber={currentPage}
          initialAsset={assembleInitialAsset}
          initialTab={assembleInitialTab}
          openTabs={tabs.filter((t) => t.id !== activeTabId)}
          onInsertPages={(newAssets, newPages, mode) => {
            if (mode === "replace-current") {
              commitSnapshot(replacePageAt(pages, currentPage - 1, newPages, false), undefined, newAssets);
              notify(`Replaced Page ${currentPage}`);
            } else if (mode === "after-current") {
              commitSnapshot(insertPagesAt(pages, currentPage, newPages), undefined, newAssets);
              notify(`Inserted ${newPages.length} page(s) after Page ${currentPage}`);
            } else {
              commitSnapshot(insertPagesAt(pages, pages.length, newPages), undefined, newAssets);
              notify(`Appended ${newPages.length} page(s) to end`);
            }
          }}
          onPickFromEncompass={() => {
            setEncompassTab("browse");
            setShowEncompass(true);
          }}
          onClose={() => {
            setShowAssembleModal(false);
            setAssembleInitialAsset(null);
            setAssembleInitialTab(null);
          }}
        />
      )}

      {showSaveToEfolderModal && pages.length > 0 && (
        <SaveToEfolderModal
          documentName={pendingUploadName || documentName}
          activeLoan={activeLoan}
          lastSelectedLoan={lastEncompassLoan}
          pendingCompressedUploadBytes={pendingCompressedUploadBytes}
          onBuildUploadBytes={buildEncompassUploadBytes}
          onBuildClassificationInput={async () => {
            let textPreview = "";
            try {
              textPreview = await Promise.race([
                extractDocumentTextForAi(sources, pages, 1, 6_000),
                new Promise<string>((resolve) => window.setTimeout(() => resolve(""), 1500)),
              ]);
            } catch {
              textPreview = "";
            }
            if (textPreview.trim().length >= 250) {
              return { textPreview };
            }
            try {
              const bytes = pendingCompressedUploadBytes ?? (await buildEncompassUploadBytes(false));
              if (bytes && bytes.byteLength > 0 && bytes.byteLength <= 10 * 1024 * 1024) {
                return { textPreview, pdfBytes: bytes };
              }
            } catch {
              // Fall back to text-only input cleanly
            }
            return { textPreview };
          }}
          onSelectLoanHistory={(loan) => setLastEncompassLoan(loan)}
          onStatusChange={setEncompassConnected}
          onOpenSettings={() => {
            setShowSaveToEfolderModal(false);
            setPendingCompressedUploadBytes(null);
            setEncompassTab("settings");
            setShowEncompass(true);
          }}
          onUploadSuccess={(loan, destLabel) => {
            setPendingCompressedUploadBytes(null);
            setPendingUploadName(null);
            notify(`Saved to ${destLabel} (${loan.borrowerName} #${loan.loanNumber})`);
          }}
          onClose={() => {
            setShowSaveToEfolderModal(false);
            setPendingCompressedUploadBytes(null);
            setPendingUploadName(null);
          }}
        />
      )}

      {/* Floating Smart AI Command Bar & Signature Audit Checklist */}
      <AiCommandBar
        open={showAiBar}
        configured={aiStatus.configured}
        hasDocument={pages.length > 0}
        sidebarOpen={pages.length > 0 && showThumbnails && !showPageGrid}
        running={aiRunning}
        liveStatus={liveStatus}
        liveInputCaption={liveInputCaption}
        liveOutputCaption={liveOutputCaption}
        entries={aiEntries}
        onSubmitPrompt={(p) => void handleAiPromptSubmit(p)}
        onQuickAudit={() => void runSignatureAuditFlow(false)}
        onOpenScanCleanup={() => setShowScanCleanupModal(true)}
        onOpenCompress={() => setShowCompressModal(true)}
        onOpenEmailDraft={handleEmail}
        onOpenLocalFile={(filePath) => {
          void executeAiAction({ id: nextId("open"), name: "open_local_file", args: { filePath } });
        }}
        onOpenOutlookAttachment={(att, insertIntoCurrent) => {
          void handleOpenOutlookAttachment(att, insertIntoCurrent);
        }}
        onToggleLiveVoice={() => void handleToggleLiveVoice()}
        onOpenSettings={() => setShowAiSettingsModal(true)}
        onClose={() => setShowAiBar(false)}
      />

      <SignatureAuditPanel
        loading={auditLoading}
        result={auditResult && auditResult.tabId === activeTabId ? auditResult.data : null}
        onJumpToPage={(pageNumber) => {
          setShowPageGrid(false);
          updateActiveTab((tab) => ({ ...tab, currentPage: pageNumber }));
          setScrollToPageSignal({ pageNumber, seq: Date.now() });
        }}
        onRerunThorough={() => void runSignatureAuditFlow(true)}
        onClose={() => setAuditResult(null)}
      />

      {showAiSettingsModal && (
        <AiSettingsModal
          status={aiStatus}
          onStatusUpdated={setAiStatus}
          onClose={() => setShowAiSettingsModal(false)}
        />
      )}

      {showSafetyModal && (
        <PdfSafetyModal
          settings={safetySettings}
          documentName={activeTab?.documentName}
          report={activeTab?.securityReport}
          trustedMatch={activeTrustedMatch}
          isDisarming={isDisarming}
          disarmProgress={disarmProgress}
          onUpdateSettings={updateSafetySettings}
          onDisarm={activeTab && activeTab.pages.length > 0 ? () => void handleDisarmActiveTab() : undefined}
          onOpenLink={(url, suspicious, reason) => {
            const cls = classifyLinkDestination(url);
            void handleOpenExternalLink({
              id: "modal-link",
              kind: "external",
              x: 0,
              y: 0,
              width: 0,
              height: 0,
              url: cls.allowed ? cls.normalizedUrl : undefined,
              label: url,
              blocked: !cls.allowed,
              suspicious: suspicious || cls.suspicious,
              warningReason: reason || cls.reason,
            });
          }}
          onClose={() => setShowSafetyModal(false)}
        />
      )}

      {showEmailDraftModal && pages.length > 0 && (
        <EmailDraftModal
          documentName={documentName}
          totalPages={pages.length}
          aiConfigured={aiStatus.configured}
          outlookConnected={outlookStatus.connected}
          outlookEmail={outlookStatus.email}
          initial={emailDraftInitial}
          onBuildPdfBytes={() => buildCurrentPdfBytes()}
          onOpenAiSettings={() => {
            setShowEmailDraftModal(false);
            setShowAiSettingsModal(true);
          }}
          onNotify={notify}
          onClose={() => {
            setShowEmailDraftModal(false);
            setEmailDraftInitial(null);
          }}
        />
      )}

      {showPrintModal && pages.length > 0 && (
        <PrintModal
          documentName={documentName}
          totalPages={pages.length}
          currentPage={currentPage}
          selectedPageNumbers={pages
            .map((p, idx) => (selectedPageIds.has(p.id) ? idx + 1 : 0))
            .filter((n) => n > 0)}
          busy={isPrinting}
          busyLabel={printBusyLabel}
          error={printError}
          onPrint={(opts) => void handleExecutePrint(opts)}
          onOpenInSystemViewer={(nums) => void handleOpenInSystemPrint(nums)}
          onSaveAsPdf={(nums) => void handleSavePagesAsPdf({ pageNumbers: nums, openInNewTab: true })}
          onClose={() => {
            if (!isPrinting) setShowPrintModal(false);
          }}
        />
      )}

      {showSavePagesModal && pages.length > 0 && (
        <SavePagesModal
          documentName={documentName}
          totalPages={pages.length}
          currentPage={currentPage}
          selectedPageNumbers={pages
            .map((p, idx) => (selectedPageIds.has(p.id) ? idx + 1 : 0))
            .filter((n) => n > 0)}
          busy={isSavingPages}
          error={savePagesError}
          onSaveAsPdf={(opts) => void handleSavePagesAsPdf(opts)}
          onSaveToEfolder={(nums) => void handleSavePagesToEfolder(nums)}
          onClose={() => {
            if (!isSavingPages) setShowSavePagesModal(false);
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 shadow-xl border text-xs font-medium ${
            toast.isError
              ? "bg-[#8f3d32] border-[#c4a265] text-[#fffaf3]"
              : "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3]"
          }`}
        >
          {toast.text}
        </div>
      )}

      {printJob &&
        createPortal(
          <div className="egan-print-sheet" aria-hidden="true">
            {printJob.pages.map((p) => (
              <div
                key={p.id}
                className={`egan-print-page ${p.isLandscape ? "is-landscape" : "is-portrait"}`}
              >
                <img src={p.url} alt="" />
              </div>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}

export default App;
