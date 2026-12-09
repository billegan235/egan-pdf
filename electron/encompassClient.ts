import type {
  EncompassAttachment,
  EncompassCredentials,
  EncompassDocument,
  EncompassLoanSummary,
  EncompassUploadPayload,
  EncompassUploadResult,
} from "./types";

const ENCOMPASS_API_BASE = "https://api.elliemae.com";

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

  async getAccessToken(): Promise<string> {
    if (!this.creds || !this.creds.clientId || !this.creds.clientSecret || !this.creds.instanceId) {
      throw new Error("Encompass API credentials are not configured.");
    }

    const now = Date.now();
    const fp = credFingerprint(this.creds);
    if (this.tokenCache && this.tokenCache.fingerprint === fp && this.tokenCache.expiresAt > now + 60_000) {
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
    this.tokenCache = {
      accessToken: json.access_token,
      expiresAt: now + (json.expires_in ?? 1800) * 1000,
      fingerprint: fp,
    };
    return json.access_token;
  }

  private async apiFetch<T = unknown>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ ok: boolean; status: number; data: T | null; rawText: string }> {
    const token = await this.getAccessToken();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchFn(`${ENCOMPASS_API_BASE}${path}`, {
      ...init,
      headers,
    });

    const rawText = await res.text();
    let data: T | null = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText) as T;
      } catch {
        data = null;
      }
    }
    return { ok: res.ok, status: res.status, data, rawText };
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

      const payload: Record<string, unknown> = {
        fields: [
          "Loan.LoanNumber",
          "Loan.BorrowerName",
          "Loan.LoanFolder",
          "Loan.LoanAmount",
          "Loan.CurrentMilestoneName",
        ],
        sortOrder: [{ canonicalName: "Loan.LastModified", order: "desc" }],
      };

      if (terms.length === 1) {
        payload.filter = terms[0];
      } else if (terms.length > 1) {
        payload.filter = { operator: "and", terms };
      }

      const res = await this.apiFetch<
        Array<{
          loanGuid?: string;
          fields?: Record<string, string | number | null | undefined>;
        }>
      >(`/encompass/v1/loanPipeline?limit=${limit}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        return { ok: false, loans: [], error: res.rawText || `Pipeline search failed (${res.status})` };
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
        return {
          id: String(d.id ?? ""),
          title: String(d.title ?? d.documentName ?? "Untitled Document"),
          applicationName: d.applicationName ? String(d.applicationName) : undefined,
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

      // Try standard v3 endpoint first, fall back to batch attachmentDownloadUrl
      let dlUrl: string | undefined;
      let authHeader: string | undefined;

      const primary = await this.apiFetch<{ url?: string; mediaUrl?: string; authorizationHeader?: string }>(
        `/encompass/v3/loans/${encLoan}/attachments/${encAtt}/url`,
        { method: "POST", body: JSON.stringify({}) }
      );

      if (primary.ok && (primary.data?.url || primary.data?.mediaUrl)) {
        dlUrl = primary.data.url ?? primary.data.mediaUrl;
        authHeader = primary.data.authorizationHeader;
      } else {
        const fallback = await this.apiFetch<
          | { url?: string; mediaUrl?: string; authorizationHeader?: string }
          | Array<{ id?: string; url?: string; mediaUrl?: string; authorizationHeader?: string }>
        >(`/encompass/v3/loans/${encLoan}/attachmentDownloadUrl`, {
          method: "POST",
          body: JSON.stringify({ attachmentIds: [attachmentId] }),
        });

        if (fallback.ok && fallback.data) {
          const item = Array.isArray(fallback.data) ? fallback.data[0] : fallback.data;
          dlUrl = item?.url ?? item?.mediaUrl;
          authHeader = item?.authorizationHeader;
        } else {
          return {
            ok: false,
            error: primary.rawText || fallback.rawText || `Could not get download URL (${primary.status})`,
          };
        }
      }

      if (!dlUrl) {
        return { ok: false, error: "Encompass did not return a media download URL." };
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

  async uploadAttachment(payload: EncompassUploadPayload): Promise<EncompassUploadResult> {
    try {
      const encLoan = encodeURIComponent(payload.loanGuid);
      const assignTo = payload.documentId
        ? { entityType: "Document", entityId: payload.documentId }
        : payload.documentName
          ? { entityType: "Document", entityName: payload.documentName }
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
        const errMsg = urlRes.rawText || `Upload URL error (${urlRes.status})`;
        const isLocked =
          urlRes.status === 409 ||
          /lock/i.test(errMsg) ||
          /currently checked out/i.test(errMsg);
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
