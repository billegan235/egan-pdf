import type { PdfSecurityReport } from "../lib/pdfSecurityScanner";

export type AnnotationKind =
  | "text"
  | "date"
  | "signature"
  | "stamp"
  | "whiteout"
  | "redact"
  | "highlight"
  | "line"
  | "rectangle"
  | "circle";

export interface PageAnnotation {
  id: string;
  kind: AnnotationKind;
  /** Normalized coordinates (0..1) relative to displayed page width/height, origin top-left */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Optional normalized end point (0..1) for line annotations */
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  color?: string;
  filled?: boolean;
  fillColor?: string;
  opacity?: number;
  strokeWidth?: number;
  imageDataUrl?: string;
}

export interface SourceAsset {
  id: string;
  kind: "pdf" | "image";
  name: string;
  bytes: Uint8Array;
  mimeType: string;
  filePath?: string;
}

export interface PageRef {
  id: string;
  sourceId: string;
  sourcePageIndex: number;
  baseRotation: 0 | 90 | 180 | 270;
  rotationDelta: 0 | 90 | 180 | 270;
  /** Displayed width in points when rotationDelta === 0 */
  widthPt: number;
  /** Displayed height in points when rotationDelta === 0 */
  heightPt: number;
  /** Optional cleaned/enhanced raster replacement bytes (from Clean Up Doc) */
  enhancedImageBytes?: Uint8Array;
  enhancedMime?: "image/jpeg" | "image/png";
  annotations: PageAnnotation[];
}

export interface DocumentSnapshot {
  pages: PageRef[];
  cutAfterIndices: number[];
}

export interface ActiveLoanContext {
  loanGuid: string;
  loanNumber: string;
  borrowerName: string;
  attachmentId?: string;
  attachmentTitle?: string;
  documentId?: string;
  documentTitle?: string;
}

export type ActiveTool =
  | "select"
  | "text"
  | "date"
  | "stamp"
  | "whiteout"
  | "redact"
  | "highlight"
  | "line"
  | "rectangle"
  | "circle";

export interface DocumentTab {
  id: string;
  sources: Map<string, SourceAsset>;
  pages: PageRef[];
  cutAfterIndices: number[];
  undoStack: DocumentSnapshot[];
  redoStack: DocumentSnapshot[];
  documentName: string;
  documentPath: string | null;
  isDirty: boolean;
  activeLoan: ActiveLoanContext | null;
  currentPage: number;
  zoomMode: "fit-width" | "custom";
  customZoomScale: number;
  selectedPageIds: Set<string>;
  showThumbnails: boolean;
  securityReport?: PdfSecurityReport | null;
  securityApproved?: boolean;
  securityBannerDismissed?: boolean;
}
