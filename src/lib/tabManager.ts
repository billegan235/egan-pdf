import { nextId } from "./pdfEngine";
import type { PdfSecurityReport } from "./pdfSecurityScanner";
import type {
  ActiveLoanContext,
  DocumentTab,
  PageRef,
  SourceAsset,
} from "../types/pdf";

export const EGAN_TAB_DRAG_MIME = "application/x-egan-tab-id";

export function createDocumentTab(params: {
  id: string;
  sources: Map<string, SourceAsset>;
  pages: PageRef[];
  documentName: string;
  documentPath: string | null;
  activeLoan: ActiveLoanContext | null;
  isDirty?: boolean;
  securityReport?: PdfSecurityReport | null;
  securityApproved?: boolean;
  securityBannerDismissed?: boolean;
}): DocumentTab {
  return {
    id: params.id,
    sources: new Map(params.sources),
    pages: params.pages,
    cutAfterIndices: [],
    undoStack: [],
    redoStack: [],
    documentName: params.documentName,
    documentPath: params.documentPath,
    isDirty: Boolean(params.isDirty),
    activeLoan: params.activeLoan,
    currentPage: 1,
    zoomMode: "fit-width",
    customZoomScale: 1,
    selectedPageIds: new Set(),
    showThumbnails: params.pages.length > 1,
    ...(params.securityReport !== undefined ? { securityReport: params.securityReport } : {}),
    ...(params.securityApproved !== undefined ? { securityApproved: params.securityApproved } : {}),
    ...(params.securityBannerDismissed !== undefined
      ? { securityBannerDismissed: params.securityBannerDismissed }
      : {}),
  };
}

export function findTabByFilePath(
  tabs: DocumentTab[],
  filePath: string | null
): DocumentTab | undefined {
  const normalized = (filePath ?? "").trim();
  if (!normalized) return undefined;
  return tabs.find((t) => (t.documentPath ?? "").trim() === normalized);
}

export function upsertOpenedTab(
  tabs: DocumentTab[],
  newTab: DocumentTab
): { tabs: DocumentTab[]; activeTabId: string; reusedExisting: boolean } {
  const existing = findTabByFilePath(tabs, newTab.documentPath);
  if (existing) {
    return {
      tabs,
      activeTabId: existing.id,
      reusedExisting: true,
    };
  }
  return {
    tabs: [...tabs, newTab],
    activeTabId: newTab.id,
    reusedExisting: false,
  };
}

export function closeTabAt(
  tabs: DocumentTab[],
  activeTabId: string | null,
  closingId: string
): { tabs: DocumentTab[]; activeTabId: string | null; closedTab: DocumentTab | null } {
  const idx = tabs.findIndex((t) => t.id === closingId);
  if (idx === -1) {
    return { tabs, activeTabId, closedTab: null };
  }
  const closedTab = tabs[idx];
  const nextTabs = [...tabs.slice(0, idx), ...tabs.slice(idx + 1)];
  if (nextTabs.length === 0) {
    return { tabs: [], activeTabId: null, closedTab };
  }
  if (activeTabId !== closingId) {
    return { tabs: nextTabs, activeTabId, closedTab };
  }
  const nextIdx = Math.min(idx, nextTabs.length - 1);
  return {
    tabs: nextTabs,
    activeTabId: nextTabs[nextIdx].id,
    closedTab,
  };
}

export function cycleActiveTab(
  tabs: DocumentTab[],
  activeTabId: string | null,
  delta: 1 | -1
): string | null {
  if (tabs.length === 0) return null;
  if (tabs.length === 1) return tabs[0].id;
  const idx = tabs.findIndex((t) => t.id === activeTabId);
  const start = idx === -1 ? 0 : idx;
  const nextIdx = (start + delta + tabs.length) % tabs.length;
  return tabs[nextIdx].id;
}

export function reorderTabs(
  tabs: DocumentTab[],
  fromId: string,
  toId: string
): DocumentTab[] {
  if (fromId === toId) return tabs;
  const fromIdx = tabs.findIndex((t) => t.id === fromId);
  const toIdx = tabs.findIndex((t) => t.id === toId);
  if (fromIdx === -1 || toIdx === -1) return tabs;
  const next = [...tabs];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Clone a source tab's assets & page references with fresh unique IDs
 * so combining or dropping pages from one tab into another keeps both tabs isolated.
 */
export function cloneTabPagesForInsert(sourceTab: DocumentTab): {
  clonedSources: SourceAsset[];
  clonedPages: PageRef[];
} {
  const sourceIdMap = new Map<string, string>();
  const clonedSources: SourceAsset[] = [];

  for (const [oldId, asset] of sourceTab.sources.entries()) {
    const freshId = nextId("src");
    sourceIdMap.set(oldId, freshId);
    clonedSources.push({
      ...asset,
      id: freshId,
    });
  }

  const clonedPages: PageRef[] = sourceTab.pages.map((p) => ({
    ...p,
    id: nextId("pg"),
    sourceId: sourceIdMap.get(p.sourceId) ?? p.sourceId,
    annotations: p.annotations.map((ann) => ({
      ...ann,
      id: nextId("ann"),
    })),
  }));

  return { clonedSources, clonedPages };
}
