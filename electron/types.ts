export interface OpenFileResult {
  name: string;
  path: string;
  bytes: Uint8Array;
  kind?: "pdf" | "image";
  mimeType?: string;
}

export interface PageSourceFileResult {
  name: string;
  path: string;
  kind: "pdf" | "image";
  mimeType: string;
  bytes: Uint8Array;
}

export interface SaveFileResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  name?: string;
  error?: string;
}

export interface EncompassCredentials {
  clientId: string;
  clientSecret: string;
  instanceId: string;
  username?: string;
  password?: string;
}

export interface EncompassStatus {
  configured: boolean;
  instanceId?: string;
  username?: string;
  hasPassword?: boolean;
}

export interface EncompassLoanSummary {
  loanGuid: string;
  loanNumber: string;
  borrowerName: string;
  loanFolder: string;
  loanAmount?: string;
  milestone?: string;
}

export interface EncompassDocument {
  id: string;
  title: string;
  applicationName?: string;
  status?: string;
  attachmentCount?: number;
  attachments?: Array<{ entityId?: string; entityName?: string }>;
}

export interface EncompassAttachment {
  id: string;
  title: string;
  fileName?: string;
  fileSize?: number;
  dateCreated?: string;
  createdByName?: string;
  documentId?: string;
  documentTitle?: string;
  isActive?: boolean;
}

export interface EncompassUploadPayload {
  loanGuid: string;
  title: string;
  filename: string;
  bytes: Uint8Array;
  documentId?: string;
  documentName?: string;
}

export interface EncompassUploadResult {
  ok: boolean;
  attachmentId?: string | null;
  locked?: boolean;
  error?: string;
}

export interface SavedStamp {
  id: string;
  label: string;
  kind: "signature" | "initials" | "text";
  imageDataUrl?: string;
  text?: string;
  color?: string;
}

export interface RecentFileEntry {
  path: string;
  name: string;
  openedAt: number;
}

export interface UpdateStatus {
  state: "idle" | "checking" | "available" | "downloading" | "downloaded" | "up-to-date" | "error";
  currentVersion: string;
  version?: string;
  percent?: number;
  manualOnly?: boolean;
  downloadUrl?: string;
  message?: string;
}

export interface AiSettings {
  searchFolders: string[];
  enableWebSearch: boolean;
  voiceName: string;
}

export interface AiStatus {
  configured: boolean;
  settings: AiSettings;
  model: string;
  liveModel: string;
}

export type AiAuditIssueType =
  | "missing_signature"
  | "missing_initial"
  | "missing_date"
  | "incomplete_field";

export interface AiAuditFinding {
  pageNumber: number;
  issueType: AiAuditIssueType;
  party: string;
  detail: string;
  confidence: "high" | "medium" | "low";
}

export interface AiAuditResult {
  ok: boolean;
  documentName: string;
  totalPagesAudited: number;
  clean: boolean;
  summary: string;
  findings: AiAuditFinding[];
  error?: string;
}

export interface AiLocalFileMatch {
  path: string;
  name: string;
  folder: string;
  sizeBytes: number;
  modifiedAt: number;
  reason: string;
}

export interface OutlookStatus {
  connected: boolean;
  email?: string;
  displayName?: string;
  tenantId: string;
  clientId: string;
  usingCustomApp: boolean;
}

export interface OutlookAttachmentItem {
  messageId: string;
  attachmentId: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  subject: string;
  fromName: string;
  fromEmail: string;
  receivedDateTime: string;
  preview: string;
}

export interface OutlookDraftPayload {
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
  filename?: string;
  bytes?: Uint8Array;
  target?: "auto" | "desktop" | "cloud";
}

export interface OutlookDraftResult {
  ok: boolean;
  mode?: "graph" | "desktop-outlook" | "apple-mail" | "folder";
  webLink?: string;
  message?: string;
  error?: string;
}

export interface AiActionCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AiEfolderClassificationResult {
  ok: boolean;
  matched?: boolean;
  documentId?: string;
  documentTitle?: string;
  confidence?: number;
  model?: string;
  skippedReason?: string;
}

export interface AiDocumentContext {
  hasDocument: boolean;
  documentName: string;
  totalPages: number;
  currentPage: number;
  selectedPages: number[];
  activeLoanLabel?: string;
  openTabNames: string[];
  documentTextPreview?: string;
}

export interface AiCommandMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AiCommandResponse {
  ok: boolean;
  replyText: string;
  actions: AiActionCall[];
  localFiles?: AiLocalFileMatch[];
  outlookAttachments?: OutlookAttachmentItem[];
  error?: string;
}

export type AiLiveEvent =
  | { type: "status"; status: "connecting" | "connected" | "closed" | "error"; message?: string }
  | { type: "audio"; data: string }
  | { type: "input_transcript"; text: string }
  | { type: "output_transcript"; text: string }
  | { type: "interrupted" }
  | { type: "turn_complete" }
  | {
      type: "tool_call";
      calls: AiActionCall[];
      localFiles?: AiLocalFileMatch[];
      outlookAttachments?: OutlookAttachmentItem[];
    }
  | { type: "error"; message: string };

export interface PrintDeviceInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
  description?: string;
}

export type PrintDuplexMode = "simplex" | "long-edge" | "short-edge";

export interface PrintPdfDirectPayload {
  bytes: Uint8Array;
  filename: string;
  printerName?: string;
  copies?: number;
  color?: boolean;
  duplex?: PrintDuplexMode;
  openInSystemViewer?: boolean;
}

export interface PrintWindowOptions {
  silent?: boolean;
  deviceName?: string;
  copies?: number;
  color?: boolean;
  duplex?: PrintDuplexMode;
}

export interface ClipboardPayload {
  text: string;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
}

export interface ClearPdfBridge {
  signalRendererReady: () => void;
  readClipboardText: () => Promise<string>;
  readClipboardPayload: () => Promise<ClipboardPayload>;
  writeClipboardText: (text: string) => Promise<void>;
  pasteNative: () => Promise<void>;
  setClipboardContextState: (state: { canCopy: boolean; canCut: boolean }) => void;
  openNewWindow: (initialFile?: OpenFileResult) => Promise<void>;
  closeCurrentWindow: () => void;
  getPathForFile: (file: File) => string;
  onExternalFileOpen: (cb: (file: OpenFileResult) => void) => () => void;
  onMenuCommand: (cb: (cmd: string) => void) => () => void;
  openPdfDialog: (multi?: boolean) => Promise<PageSourceFileResult[]>;
  openPageSourceDialog: (multi?: boolean) => Promise<PageSourceFileResult[]>;
  convertFileBytes: (
    name: string,
    bytes: Uint8Array
  ) => Promise<{ ok: boolean; file?: PageSourceFileResult; error?: string }>;
  readFilePath: (filePath: string) => Promise<PageSourceFileResult | null>;
  savePdf: (filePath: string | null, bytes: Uint8Array, suggestedName?: string) => Promise<SaveFileResult>;
  savePdfAs: (bytes: Uint8Array, suggestedName?: string) => Promise<SaveFileResult>;
  saveMultiplePdfs: (
    files: Array<{ name: string; bytes: Uint8Array }>
  ) => Promise<{ ok: boolean; canceled?: boolean; folderPath?: string; count?: number; error?: string }>;
  emailPdf: (filename: string, bytes: Uint8Array) => Promise<{ ok: boolean; error?: string }>;
  openExternalUrl: (url: string) => Promise<{ ok: boolean; error?: string }>;
  getPrinters: () => Promise<{
    ok: boolean;
    platform: string;
    printers: PrintDeviceInfo[];
    error?: string;
  }>;
  printPdfDirect: (payload: PrintPdfDirectPayload) => Promise<{
    ok: boolean;
    fallbackToWindowPrint?: boolean;
    message?: string;
    error?: string;
  }>;
  printWindow: (options?: PrintWindowOptions) => Promise<{
    ok: boolean;
    canceled?: boolean;
    error?: string;
  }>;
  loadStamps: () => Promise<SavedStamp[]>;
  saveStamps: (stamps: SavedStamp[]) => Promise<boolean>;
  recents: {
    list: () => Promise<RecentFileEntry[]>;
    add: (filePath: string, name?: string) => Promise<RecentFileEntry[]>;
    open: (filePath: string) => Promise<{
      ok: boolean;
      missing?: boolean;
      file?: PageSourceFileResult;
      error?: string;
    }>;
    clear: () => Promise<boolean>;
    onUpdated: (cb: (entries: RecentFileEntry[]) => void) => () => void;
  };
  encompass: {
    getStatus: () => Promise<EncompassStatus>;
    saveCredentials: (creds: EncompassCredentials) => Promise<{ ok: boolean; error?: string }>;
    clearCredentials: () => Promise<boolean>;
    testConnection: () => Promise<{ ok: boolean; folders?: string[]; error?: string }>;
    listFolders: () => Promise<{ ok: boolean; folders: string[]; error?: string }>;
    searchPipeline: (params: {
      folder?: string;
      query?: string;
      limit?: number;
    }) => Promise<{ ok: boolean; loans: EncompassLoanSummary[]; error?: string }>;
    listEfolder: (loanGuid: string) => Promise<{
      ok: boolean;
      documents: EncompassDocument[];
      attachments: EncompassAttachment[];
      error?: string;
    }>;
    downloadAttachment: (
      loanGuid: string,
      attachmentId: string
    ) => Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }>;
    uploadAttachment: (payload: EncompassUploadPayload) => Promise<EncompassUploadResult>;
  };
  updater: {
    getStatus: () => Promise<UpdateStatus>;
    checkForUpdates: (manual?: boolean) => Promise<UpdateStatus>;
    downloadUpdate: () => Promise<void>;
    installUpdate: () => Promise<void>;
    openReleasesPage: () => Promise<void>;
    onStatus: (cb: (status: UpdateStatus) => void) => () => void;
  };
  ai: {
    getStatus: () => Promise<AiStatus>;
    saveSettings: (payload: {
      apiKey?: string;
      settings: AiSettings;
    }) => Promise<{ ok: boolean; status?: AiStatus; error?: string }>;
    clearApiKey: () => Promise<{ ok: boolean; status: AiStatus }>;
    pickSearchFolder: () => Promise<string | null>;
    testConnection: (candidateApiKey?: string) => Promise<{
      ok: boolean;
      model?: string;
      error?: string;
    }>;
    runSignatureAudit: (payload: {
      bytes: Uint8Array;
      documentName: string;
      totalPages: number;
      thorough?: boolean;
    }) => Promise<AiAuditResult>;
    runCommand: (payload: {
      prompt: string;
      history: AiCommandMessage[];
      docContext: AiDocumentContext;
      pdfBytes?: Uint8Array;
    }) => Promise<AiCommandResponse>;
    analyzeDocument: (payload: {
      bytes: Uint8Array;
      documentName: string;
      totalPages: number;
      currentPage: number;
      question: string;
      pageNumbers?: number[];
    }) => Promise<{ ok: boolean; answer?: string; error?: string }>;
    classifyEfolder: (payload: {
      documentName: string;
      textPreview?: string;
      pdfBytes?: Uint8Array;
      documents: EncompassDocument[];
    }) => Promise<AiEfolderClassificationResult>;
    searchLocalFiles: (query: string) => Promise<{
      ok: boolean;
      matches: AiLocalFileMatch[];
      error?: string;
    }>;
    checkMicPermission: () => Promise<{
      ok: boolean;
      status: string;
      error?: string;
    }>;
    liveStart: (docContext: AiDocumentContext) => Promise<{ ok: boolean; error?: string }>;
    liveSendAudio: (base64Pcm16k: string) => void;
    liveSendText: (text: string) => void;
    liveSendToolResults: (
      results: Array<{ id: string; name: string; response: Record<string, unknown> }>
    ) => void;
    liveStop: () => Promise<void>;
    onLiveEvent: (cb: (event: AiLiveEvent) => void) => () => void;
  };
  outlook: {
    getStatus: () => Promise<OutlookStatus>;
    signIn: (overrides?: {
      tenantId?: string;
      clientId?: string;
    }) => Promise<{ ok: boolean; status?: OutlookStatus; error?: string; setupHint?: string }>;
    signOut: () => Promise<OutlookStatus>;
    searchAttachments: (query: string) => Promise<{
      ok: boolean;
      items: OutlookAttachmentItem[];
      error?: string;
    }>;
    downloadAttachment: (
      messageId: string,
      attachmentId: string,
      filename: string
    ) => Promise<{ ok: boolean; file?: PageSourceFileResult; error?: string }>;
    createDraft: (payload: OutlookDraftPayload) => Promise<OutlookDraftResult>;
    draftEmailWithAi: (payload: {
      instructions: string;
      documentName?: string;
      currentSummary?: string;
    }) => Promise<{
      ok: boolean;
      to?: string[];
      cc?: string[];
      subject?: string;
      body?: string;
      error?: string;
    }>;
  };
  esign: {
    openStudio: (
      payload?: { filename: string; bytes: Uint8Array } | null
    ) => Promise<{ ok: boolean; error?: string }>;
  };
}
