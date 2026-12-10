import type {
  EncompassAttachment,
  EncompassCredentials,
  EncompassDocument,
  EncompassLoanSummary,
  EncompassUploadPayload,
  EncompassUploadResult,
} from "./types";

const ENCOMPASS_API_BASE = "https://api.elliemae.com";

function formatEncompassError(
  data: unknown,
  rawText: string,
  fallback: string
): string {
  if (data && typeof data === "object") {
    const obj = data as { details?: unknown; summary?: unknown; message?: unknown };
    const details = typeof obj.details === "string" ? obj.details.trim() : "";
    const summary = typeof obj.summary === "string" ? obj.summary.trim() : "";
    const message = typeof obj.message === "string" ? obj.message.trim() : "";
    if (details && summary && !details.toLowerCase().includes(summary.toLowerCase())) {
      return `${summary}: ${details}`;
    }
    if (details) return details;
    if (message) return message;
    if (summary) return summary;
  }
  return rawText.trim() || fallback;
}

export type FetchLike = typeof fetch;

interface TokenCache {
  accessToken: string;
  expiresAt: number;
  fingerprint: string;
}

function credFingerprint(creds: EncompassCredentials): string {
  return `${creds.clientId}|${creds.instanceId}|${creds.username ?? ""}`;
}

export class EncompassApiClient {
  private creds: EncompassCredentials | null = null;
  private tokenCache: TokenCache | null = null;
  private readonly fetchFn: FetchLike;

  constructor(fetchFn: FetchLike = fetch) {
    this.fetchFn = fetchFn;
  }

  setCredentials(creds: EncompassCredentials | null): void {
    this.creds = creds;
    this.tokenCache = null;
  }

  getCredentials(): EncompassCredentials | null {
    return this.creds;
  }

  async getAccessToken(forceRefresh = false): Promise<string> {
    if (!this.creds || !this.creds.clientId || !this.creds.clientSecret || !this.creds.instanceId) {
      throw new Error("Encompass API credentials are not configured.");
    }

    const now = Date.now();
    const fp = credFingerprint(this.creds);
    if (
      !forceRefresh &&
      this.tokenCache &&
      this.tokenCache.fingerprint === fp &&
      this.tokenCache.expiresAt > now + 60_000
    ) {
      return this.tokenCache.accessToken;
    }

    const body = new URLSearchParams();
    if (this.creds.username && this.creds.password) {
      body.set("grant_type", "password");
      body.set("username", `${this.creds.username}@encompass:${this.creds.instanceId}`);
      body.set("password", this.creds.password);
    } else {
      body.set("grant_type", "client_credentials");
      body.set("instance_id", this.creds.instanceId);
    }
    body.set("scope", "lp");

    const basicAuth = Buffer.from(`${this.creds.clientId}:${this.creds.clientSecret}`).toString("base64");
    const res = await this.fetchFn(`${ENCOMPASS_API_BASE}/oauth2/v1/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Encompass OAuth failed (${res.status}): ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as { access_token: string; expires_in?: number };
    const ttlSeconds = Math.min(Math.max(json.expires_in ?? 900, 120), 1500);
    this.tokenCache = {
      accessToken: json.access_token,
      expiresAt: now + ttlSeconds * 1000,
      fingerprint: fp,
    };
    return json.access_token;
  }

  private async apiFetch<T = unknown>(
    path: string,
    init: RequestInit = {},
    retryOn401 = true
  ): Promise<{
    ok: boolean;
    status: number;
    data: T | null;
    rawText: string;
    location: string | null;
  }> {
    const token = await this.getAccessToken(false);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchFn(`${ENCOMPASS_API_BASE}${path}`, {
      ...init,
      headers,
    });

    if (res.status === 401 && retryOn401) {
      this.tokenCache = null;
      await this.getAccessToken(true);
      return this.apiFetch<T>(path, init, false);
    }

    const rawText = await res.text();
    let data: T | null = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText) as T;
      } catch {
        data = null;
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      rawText,
      location: res.headers.get("location"),
    };
  }

  async listFolders(): Promise<{ ok: boolean; folders: string[]; error?: string }> {
    try {
      const res = await this.apiFetch<Array<{ name?: string } | string>>("/encompass/v1/loanFolders");
      if (!res.ok) {
        return { ok: false, folders: [], error: res.rawText || `HTTP ${res.status}` };
      }
      const folders = (res.data ?? [])
        .map((item) => (typeof item === "string" ? item : item.name ?? ""))
        .filter(Boolean);
      return { ok: true, folders };
    } catch (err) {
      return { ok: false, folders: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  async testConnection(): Promise<{ ok: boolean; folders?: string[]; error?: string }> {
    const res = await this.listFolders();
    return res.ok ? { ok: true, folders: res.folders } : { ok: false, error: res.error };
  }

  async searchPipeline(params: {
    folder?: string;
    query?: string;
    limit?: number;
  }): Promise<{ ok: boolean; loans: EncompassLoanSummary[]; error?: string }> {
    try {
      const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
      const terms: Array<Record<string, unknown>> = [];

      if (params.folder && params.folder !== "ALL") {
        terms.push({
          canonicalName: "Loan.LoanFolder",
          value: params.folder,
          matchType: "exact",
        });
      }

      const q = (params.query ?? "").trim();
      if (q) {
        const looksLikeLoanNumber = /^[0-9-]+$/.test(q);
        if (looksLikeLoanNumber) {
          terms.push({
            canonicalName: "Loan.LoanNumber",
            value: q,
            matchType: "contains",
          });
        } else {
          terms.push({
            canonicalName: "Fields.4002",
            value: q,
            matchType: "startsWith",
          });
        }
      }

      const buildPipelineBody = (filter: Record<string, unknown>) =>
        JSON.stringify({
          fields: [
            "Loan.LoanNumber",
            "Loan.BorrowerName",
            "Loan.LoanFolder",
            "Loan.LoanAmount",
            "Loan.CurrentMilestoneName",
          ],
          sortOrder: [{ canonicalName: "Loan.LastModified", order: "desc" }],
          filter,
        });

      const runPipelineFetch = (filter: Record<string, unknown>) =>
        this.apiFetch<
          Array<{
            loanGuid?: string;
            fields?: Record<string, string | number | null | undefined>;
          }>
        >(`/encompass/v1/loanPipeline?limit=${limit}`, {
          method: "POST",
          body: buildPipelineBody(filter),
        });

      const filter: Record<string, unknown> =
        terms.length === 1
          ? terms[0]
          : terms.length > 1
            ? { operator: "and", terms }
            : {
                canonicalName: "Loan.LastModified",
                value: "2000-01-01T00:00:00Z",
                matchType: "isNotEmpty",
              };

      let res = await runPipelineFetch(filter);
      if (!res.ok && terms.length === 0 && res.status === 400) {
        res = await runPipelineFetch({
          canonicalName: "Loan.LastModified",
          matchType: "greaterThan",
          value: "1990-01-01T00:00:00Z",
          precision: "day",
        });
      }

      if (!res.ok) {
        return {
          ok: false,
          loans: [],
          error: formatEncompassError(
            res.data,
            res.rawText,
            `Pipeline search failed (${res.status})`
          ),
        };
      }

      const loans: EncompassLoanSummary[] = (res.data ?? [])
        .filter((row) => Boolean(row.loanGuid))
        .map((row) => {
          const f = row.fields ?? {};
          return {
            loanGuid: String(row.loanGuid),
            loanNumber: String(f["Loan.LoanNumber"] ?? ""),
            borrowerName: String(f["Loan.BorrowerName"] ?? "Unnamed Borrower"),
            loanFolder: String(f["Loan.LoanFolder"] ?? ""),
            loanAmount: f["Loan.LoanAmount"] != null ? String(f["Loan.LoanAmount"]) : undefined,
            milestone: f["Loan.CurrentMilestoneName"]
              ? String(f["Loan.CurrentMilestoneName"])
              : undefined,
          };
        });

      return { ok: true, loans };
    } catch (err) {
      return { ok: false, loans: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  async listEfolder(loanGuid: string): Promise<{
    ok: boolean;
    documents: EncompassDocument[];
    attachments: EncompassAttachment[];
    error?: string;
  }> {
    try {
      const encoded = encodeURIComponent(loanGuid);
      const [docsRes, attRes] = await Promise.all([
        this.apiFetch<Array<Record<string, unknown>>>(`/encompass/v3/loans/${encoded}/documents`),
        this.apiFetch<Array<Record<string, unknown>>>(`/encompass/v3/loans/${encoded}/attachments`),
      ]);

      if (!docsRes.ok && !attRes.ok) {
        return {
          ok: false,
          documents: [],
          attachments: [],
          error: docsRes.rawText || attRes.rawText || "Failed to load eFolder",
        };
      }

      const documents: EncompassDocument[] = (docsRes.data ?? []).map((d) => {
        const atts = Array.isArray(d.attachments)
          ? (d.attachments as Array<{ entityId?: string; entityName?: string }>)
          : [];
        const appEntityName =
          d.application && typeof d.application === "object"
            ? (d.application as { entityName?: unknown }).entityName
            : undefined;
        return {
          id: String(d.id ?? d.documentId ?? ""),
          title: String(d.title ?? d.documentName ?? "Untitled Document"),
          applicationName: d.applicationName
            ? String(d.applicationName)
            : appEntityName
              ? String(appEntityName)
              : undefined,
          status: d.status ? String(d.status) : undefined,
          attachmentCount: atts.length,
          attachments: atts,
        };
      });

      const docByAttachment = new Map<string, { id: string; title: string }>();
      for (const doc of documents) {
        for (const ref of doc.attachments ?? []) {
          if (ref.entityId) {
            docByAttachment.set(ref.entityId, { id: doc.id, title: doc.title });
          }
        }
      }

      const attachments: EncompassAttachment[] = (attRes.data ?? [])
        .map((a) => {
          const id = String(a.id ?? a.attachmentId ?? "");
          const assignedDoc =
            docByAttachment.get(id) ??
            (a.documentRef && typeof a.documentRef === "object"
              ? {
                  id: String((a.documentRef as Record<string, unknown>).entityId ?? ""),
                  title: String((a.documentRef as Record<string, unknown>).entityName ?? ""),
                }
              : undefined);
          return {
            id,
            title: String(a.title ?? a.fileName ?? "Attachment"),
            fileName: a.fileName ? String(a.fileName) : undefined,
            fileSize: typeof a.fileSize === "number" ? a.fileSize : undefined,
            dateCreated: a.dateCreated ? String(a.dateCreated) : undefined,
            createdByName: a.createdByName ? String(a.createdByName) : undefined,
            documentId: assignedDoc?.id || undefined,
            documentTitle: assignedDoc?.title || undefined,
            isActive: typeof a.isActive === "boolean" ? a.isActive : true,
          };
        })
        .filter((a) => Boolean(a.id));

      return { ok: true, documents, attachments };
    } catch (err) {
      return {
        ok: false,
        documents: [],
        attachments: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async downloadAttachment(
    loanGuid: string,
    attachmentId: string
  ): Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }> {
    try {
      const encLoan = encodeURIComponent(loanGuid);
      const encAtt = encodeURIComponent(attachmentId);

      type DownloadMeta = {
        url?: string;
        mediaUrl?: string;
        attachmentDownloadUrl?: string;
        downloadUrl?: string;
        authorizationHeader?: string;
      };

      const pickDownloadMeta = (json: unknown): DownloadMeta | null => {
        if (!json || typeof json !== "object") return null;
        if (Array.isArray(json)) return (json[0] as DownloadMeta | undefined) ?? null;
        const rec = json as Record<string, unknown>;
        const data =
          rec.data && typeof rec.data === "object"
            ? (rec.data as Record<string, unknown>)
            : null;
        const arr =
          (Array.isArray(rec.attachments) && rec.attachments) ||
          (Array.isArray(data?.attachments) && data.attachments) ||
          null;
        if (arr && arr.length > 0 && arr[0] && typeof arr[0] === "object") {
          return arr[0] as DownloadMeta;
        }
        if (data) return data as DownloadMeta;
        return rec as DownloadMeta;
      };

      const extractTarget = (json: unknown): { url?: string; auth?: string } => {
        const meta = pickDownloadMeta(json);
        const url = (
          meta?.url ||
          meta?.mediaUrl ||
          meta?.attachmentDownloadUrl ||
          meta?.downloadUrl ||
          ""
        ).trim();
        const auth = meta?.authorizationHeader?.trim() || undefined;
        return { url: url || undefined, auth };
      };

      // Primary: Encompass v3 attachmentDownloadUrl expects { attachments: [attachmentId] }
      let dlUrl: string | undefined;
      let authHeader: string | undefined;
      let lastError = "";

      const primary = await this.apiFetch<unknown>(
        `/encompass/v3/loans/${encLoan}/attachmentDownloadUrl`,
        {
          method: "POST",
          body: JSON.stringify({ attachments: [attachmentId] }),
        }
      );

      if (primary.ok) {
        const picked = extractTarget(primary.data);
        dlUrl = picked.url;
        authHeader = picked.auth;
      } else {
        lastError = primary.rawText || `Could not get download URL (${primary.status})`;
      }

      // Secondary: object-shaped attachments payload for v3 variants expecting [{ id }]
      if (!dlUrl && !primary.ok && primary.status === 400) {
        const objRetry = await this.apiFetch<unknown>(
          `/encompass/v3/loans/${encLoan}/attachmentDownloadUrl`,
          {
            method: "POST",
            body: JSON.stringify({ attachments: [{ id: attachmentId }] }),
          }
        );
        if (objRetry.ok) {
          const picked = extractTarget(objRetry.data);
          dlUrl = picked.url;
          authHeader = picked.auth;
        } else if (objRetry.rawText) {
          lastError = objRetry.rawText;
        }
      }

      // Legacy fallback: Encompass v1 attachment URL endpoint
      if (!dlUrl) {
        const legacy = await this.apiFetch<unknown>(
          `/encompass/v1/loans/${encLoan}/attachments/${encAtt}/url`,
          { method: "POST", body: JSON.stringify({}) }
        );
        if (legacy.ok) {
          const picked = extractTarget(legacy.data);
          dlUrl = picked.url;
          authHeader = picked.auth;
        } else if (!lastError) {
          lastError = legacy.rawText || `Could not get download URL (${legacy.status})`;
        }
      }

      if (!dlUrl) {
        return {
          ok: false,
          error: lastError || "Encompass did not return a media download URL.",
        };
      }

      const headers: Record<string, string> = {};
      if (authHeader) {
        headers.Authorization = authHeader;
      }
      const fileRes = await this.fetchFn(dlUrl, { headers });
      if (!fileRes.ok) {
        return { ok: false, error: `Attachment download failed (${fileRes.status})` };
      }

      const arrBuf = await fileRes.arrayBuffer();
      return { ok: true, bytes: new Uint8Array(arrBuf) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async createDocumentPlaceholder(
    loanGuid: string,
    rawTitle: string
  ): Promise<{ ok: boolean; documentId?: string; locked?: boolean; error?: string }> {
    const encLoan = encodeURIComponent(loanGuid);
    const title = rawTitle.trim() || "Document";

    const tryCreate = (applicationId: string) =>
      this.apiFetch<{ documentId?: string; id?: string }>(
        `/encompass/v1/loans/${encLoan}/documents?view=entity`,
        {
          method: "POST",
          body: JSON.stringify({ title, applicationId }),
        }
      );

    let res = await tryCreate("All");
    if (!res.ok && res.status === 400 && /ApplicationId/i.test(res.rawText)) {
      res = await tryCreate("_borrower1");
    }

    const fromLocation = res.location ? res.location.split("/").filter(Boolean).pop() ?? "" : "";
    const documentId = String(res.data?.documentId ?? res.data?.id ?? fromLocation).trim();

    if (!res.ok || !documentId) {
      const formatted = formatEncompassError(
        res.data,
        res.rawText,
        `Could not create document placeholder (${res.status})`
      );
      const isLocked =
        res.status === 409 || /lock/i.test(formatted) || /currently checked out/i.test(formatted);
      if (res.status === 401) {
        return {
          ok: false,
          locked: false,
          error:
            "Encompass rejected creating the placeholder (401 Unauthorized). Open Encompass → Settings and verify your Encompass Username & Password are entered and have eFolder permissions.",
        };
      }
      return { ok: false, locked: isLocked, error: formatted };
    }

    return { ok: true, documentId };
  }

  async uploadAttachment(payload: EncompassUploadPayload): Promise<EncompassUploadResult> {
    try {
      const encLoan = encodeURIComponent(payload.loanGuid);
      let resolvedDocumentId = payload.documentId?.trim() || "";

      if (!resolvedDocumentId && payload.documentName?.trim()) {
        const created = await this.createDocumentPlaceholder(
          payload.loanGuid,
          payload.documentName.trim()
        );
        if (!created.ok || !created.documentId) {
          return {
            ok: false,
            locked: created.locked,
            error: created.error || "Could not create eFolder document placeholder.",
          };
        }
        resolvedDocumentId = created.documentId;
      }

      const assignTo = resolvedDocumentId
        ? { entityType: "Document", entityId: resolvedDocumentId }
        : undefined;

      const urlRes = await this.apiFetch<{
        attachmentId?: string;
        mediaUrl?: string;
        uploadUrl?: string;
        authorizationHeader?: string;
      }>(`/encompass/v3/loans/${encLoan}/attachmentUploadUrl`, {
        method: "POST",
        body: JSON.stringify({
          file: {
            contentType: "application/pdf",
            name: payload.filename,
            size: payload.bytes.byteLength,
          },
          title: payload.title || payload.filename,
          ...(assignTo ? { assignTo } : {}),
        }),
      });

      const targetUrl = urlRes.data?.mediaUrl ?? urlRes.data?.uploadUrl;
      if (!urlRes.ok || !targetUrl) {
        const errMsg = formatEncompassError(
          urlRes.data,
          urlRes.rawText,
          `Upload URL error (${urlRes.status})`
        );
        const isLocked =
          urlRes.status === 409 ||
          /lock/i.test(errMsg) ||
          /currently checked out/i.test(errMsg);
        if (urlRes.status === 401) {
          return {
            ok: false,
            locked: false,
            error:
              "Encompass rejected the upload (401 Unauthorized). Open Encompass → Settings and verify your Encompass Username & Password are entered and have eFolder upload permissions.",
          };
        }
        return {
          ok: false,
          locked: isLocked,
          error: errMsg,
        };
      }

      const uploadHeaders: Record<string, string> = {
        "Content-Type": "application/pdf",
      };
      if (urlRes.data?.authorizationHeader) {
        uploadHeaders.Authorization = urlRes.data.authorizationHeader;
      }

      const putRes = await this.fetchFn(targetUrl, {
        method: "PUT",
        headers: uploadHeaders,
        body: Buffer.from(payload.bytes),
      });

      if (!putRes.ok) {
        const errText = await putRes.text();
        return {
          ok: false,
          locked: putRes.status === 409 || /lock/i.test(errText),
          error: `eFolder upload failed (${putRes.status}): ${errText.slice(0, 300)}`,
        };
      }

      return {
        ok: true,
        attachmentId: urlRes.data?.attachmentId ?? null,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
