import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { shell } from "electron";
import { convertFileToSource } from "./converter";
import {
  OUTLOOK_READONLY_SCOPES,
  OUTLOOK_READWRITE_SCOPES,
  buildGraphMessagesQueryUrl,
  buildOutlookAuthorizeUrl,
  dedupeOutlookAttachments,
  formatOutlookAuthError,
  generatePkcePair,
  isUsefulDocumentAttachment,
} from "./outlookLogic";
import {
  clearOutlookTokens,
  getOutlookStatus,
  loadOutlookAppConfig,
  loadOutlookTokens,
  saveOutlookAppConfig,
  saveOutlookTokens,
  type StoredOutlookTokens,
} from "./outlookStore";
import type {
  OutlookAttachmentItem,
  OutlookDraftPayload,
  OutlookDraftResult,
  OutlookStatus,
  PageSourceFileResult,
} from "./types";

const GRAPH_INLINE_ATTACHMENT_LIMIT = 3 * 1024 * 1024;
const GRAPH_UPLOAD_SESSION_LIMIT = 35 * 1024 * 1024;
const GRAPH_UPLOAD_CHUNK_SIZE = 3 * 1024 * 1024;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function guessMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  return "application/octet-stream";
}

function runExecFile(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15000 }, (err, _stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
      } else {
        resolve();
      }
    });
  });
}

async function waitForLoopbackCallback(
  expectedState: string,
  onListening: (redirectUri: string) => Promise<void> | void
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      try {
        server.close();
      } catch {
        // Ignore close errors
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const succeed = (code: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(code);
    };

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://localhost");
        if (reqUrl.pathname !== "/" && reqUrl.pathname !== "/callback") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }

        const errParam = reqUrl.searchParams.get("error");
        const errDesc = reqUrl.searchParams.get("error_description");
        const state = reqUrl.searchParams.get("state");
        const code = reqUrl.searchParams.get("code");

        if (errParam) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            `<html><body style="font-family:-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="max-width:440px;padding:24px;border:1px solid #334155;border-radius:12px;background:#1e293b"><h2>Microsoft Sign-In Cancelled</h2><p>${escapeHtml(
              errDesc || errParam
            )}</p><p style="color:#94a3b8;font-size:13px">You can close this window and return to Egan PDF.</p></div></body></html>`
          );
          fail(new Error(errDesc || errParam));
          return;
        }

        if (!code || state !== expectedState) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            `<html><body style="font-family:-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="max-width:440px;padding:24px;border:1px solid #334155;border-radius:12px;background:#1e293b"><h2>Sign-In Verification Failed</h2><p>The response state did not match. Please try signing in again from Egan PDF.</p></div></body></html>`
          );
          fail(new Error("OAuth state mismatch."));
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          `<html><body style="font-family:-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="max-width:440px;padding:24px;border:1px solid #0284c7;border-radius:12px;background:#1e293b"><h2 style="margin-top:0;color:#38bdf8">Signed into Microsoft 365</h2><p>Egan PDF is now connected to your Outlook inbox. You can close this browser tab and return to Egan PDF.</p></div></body></html>`
        );
        succeed(code);
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    });

    server.on("error", (err) => fail(err));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        fail(new Error("Could not open local sign-in callback port."));
        return;
      }
      const redirectUri = `http://localhost:${address.port}`;
      timer = setTimeout(() => {
        fail(new Error("Microsoft sign-in timed out after 3 minutes."));
      }, 180_000);
      Promise.resolve(onListening(redirectUri)).catch((err) =>
        fail(err instanceof Error ? err : new Error(String(err)))
      );
    });
  });
}

async function exchangeToken(
  tenantId: string,
  params: Record<string, string>
): Promise<{
  ok: true;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
} | {
  ok: false;
  rawError: string;
}> {
  const url = `https://login.microsoftonline.com/${encodeURIComponent(
    tenantId
  )}/oauth2/v2.0/token`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, rawError: text };
  }
  const json = JSON.parse(text) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!json.access_token) {
    return { ok: false, rawError: "Microsoft did not return an access token." };
  }
  return {
    ok: true,
    accessToken: json.access_token,
    refreshToken: json.refresh_token || "",
    expiresIn: Number(json.expires_in || 3600),
    scope: json.scope || "",
  };
}

export async function signInWithMicrosoft(overrides?: {
  tenantId?: string;
  clientId?: string;
}): Promise<{ ok: boolean; status?: OutlookStatus; error?: string; setupHint?: string }> {
  if (overrides) {
    saveOutlookAppConfig(overrides);
  }
  const cfg = loadOutlookAppConfig();
  const { state, codeVerifier, codeChallenge } = generatePkcePair();

  try {
    let redirectUriUsed = "";
    const code = await waitForLoopbackCallback(state, async (redirectUri) => {
      redirectUriUsed = redirectUri;
      const authUrl = buildOutlookAuthorizeUrl({
        tenantId: cfg.tenantId,
        clientId: cfg.clientId,
        redirectUri,
        state,
        codeChallenge,
        scopes: OUTLOOK_READWRITE_SCOPES,
      });
      await shell.openExternal(authUrl);
    });

    let tokenRes = await exchangeToken(cfg.tenantId, {
      client_id: cfg.clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUriUsed,
      code_verifier: codeVerifier,
      scope: OUTLOOK_READWRITE_SCOPES,
    });

    if (!tokenRes.ok && /AADSTS65001|AADSTS90094|Mail\.ReadWrite/i.test(tokenRes.rawError)) {
      tokenRes = await exchangeToken(cfg.tenantId, {
        client_id: cfg.clientId,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUriUsed,
        code_verifier: codeVerifier,
        scope: OUTLOOK_READONLY_SCOPES,
      });
    }

    if (!tokenRes.ok) {
      const formatted = formatOutlookAuthError(tokenRes.rawError);
      return { ok: false, ...formatted };
    }

    const meRes = await fetch(
      "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",
      { headers: { Authorization: `Bearer ${tokenRes.accessToken}` } }
    );
    const meJson = meRes.ok
      ? ((await meRes.json()) as {
          displayName?: string;
          mail?: string;
          userPrincipalName?: string;
        })
      : {};

    const tokens: StoredOutlookTokens = {
      accessToken: tokenRes.accessToken,
      refreshToken: tokenRes.refreshToken,
      expiresAt: Date.now() + Math.max(60, tokenRes.expiresIn - 120) * 1000,
      email: meJson.mail || meJson.userPrincipalName || "Microsoft 365 User",
      displayName: meJson.displayName || "",
      scope: tokenRes.scope,
    };

    const saved = saveOutlookTokens(tokens);
    if (!saved.ok) {
      return { ok: false, error: saved.error };
    }
    return { ok: true, status: getOutlookStatus() };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const formatted = formatOutlookAuthError(rawMsg);
    return { ok: false, ...formatted };
  }
}

export async function getValidOutlookAccessToken(): Promise<{
  ok: true;
  token: string;
  tokens: StoredOutlookTokens;
} | {
  ok: false;
  error: string;
}> {
  const existing = loadOutlookTokens();
  if (!existing) {
    return { ok: false, error: "Not signed into Microsoft 365 yet." };
  }
  if (existing.accessToken && existing.expiresAt > Date.now() + 30_000) {
    return { ok: true, token: existing.accessToken, tokens: existing };
  }

  const cfg = loadOutlookAppConfig();
  const refreshed = await exchangeToken(cfg.tenantId, {
    client_id: cfg.clientId,
    grant_type: "refresh_token",
    refresh_token: existing.refreshToken,
    scope: existing.scope || OUTLOOK_READONLY_SCOPES,
  });

  if (!refreshed.ok) {
    const formatted = formatOutlookAuthError(refreshed.rawError);
    return { ok: false, error: formatted.error };
  }

  const next: StoredOutlookTokens = {
    ...existing,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken || existing.refreshToken,
    expiresAt: Date.now() + Math.max(60, refreshed.expiresIn - 120) * 1000,
    scope: refreshed.scope || existing.scope,
  };
  saveOutlookTokens(next);
  return { ok: true, token: next.accessToken, tokens: next };
}

export async function searchOutlookAttachments(query: string): Promise<{
  ok: boolean;
  items: OutlookAttachmentItem[];
  error?: string;
}> {
  const auth = await getValidOutlookAccessToken();
  if (!auth.ok) {
    return { ok: false, items: [], error: auth.error };
  }

  try {
    const { url, usesSearch } = buildGraphMessagesQueryUrl(query, 20);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${auth.token}`,
    };
    if (usesSearch) {
      headers["ConsistencyLevel"] = "eventual";
    }

    const msgRes = await fetch(url, { headers });
    if (!msgRes.ok) {
      const errText = await msgRes.text();
      if (msgRes.status === 401) {
        clearOutlookTokens();
        return {
          ok: false,
          items: [],
          error: "Microsoft session expired. Click Outlook → Sign in with Microsoft 365 again.",
        };
      }
      return {
        ok: false,
        items: [],
        error: `Outlook search failed (${msgRes.status}): ${errText.slice(0, 260)}`,
      };
    }

    const msgJson = (await msgRes.json()) as {
      value?: Array<{
        id: string;
        subject?: string;
        receivedDateTime?: string;
        hasAttachments?: boolean;
        bodyPreview?: string;
        from?: { emailAddress?: { name?: string; address?: string } };
      }>;
    };

    let messages = (msgJson.value || []).filter((m) => m.hasAttachments === true);

    // If the latest 50 emails had no attachments during an empty browse, fall back to KQL search across older mail
    if (!usesSearch && messages.length === 0) {
      const fallbackQs = new URLSearchParams({
        $search: '"hasAttachments:true"',
        $top: "25",
        $select: "id,subject,from,receivedDateTime,hasAttachments,bodyPreview",
      });
      const fbRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages?${fallbackQs.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${auth.token}`,
            ConsistencyLevel: "eventual",
          },
        }
      );
      if (fbRes.ok) {
        const fbJson = (await fbRes.json()) as typeof msgJson;
        messages = (fbJson.value || []).filter((m) => m.hasAttachments !== false);
      }
    }

    messages = messages.slice(0, 20);
    const items: OutlookAttachmentItem[] = [];

    // Fetch attachments in batches of 5 to keep inbox searches snappy
    for (let i = 0; i < messages.length; i += 5) {
      const batch = messages.slice(i, i + 5);
      const attLists = await Promise.all(
        batch.map(async (msg) => {
          try {
            const attRes = await fetch(
              `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(
                msg.id
              )}/attachments?$select=id,name,contentType,size,isInline`,
              { headers: { Authorization: `Bearer ${auth.token}` } }
            );
            if (!attRes.ok) return [];
            const attData = (await attRes.json()) as {
              value?: Array<{
                id: string;
                name?: string;
                contentType?: string;
                size?: number;
                isInline?: boolean;
              }>;
            };
            const useful = (attData.value || []).filter(isUsefulDocumentAttachment);
            return useful.map<OutlookAttachmentItem>((att) => ({
              messageId: msg.id,
              attachmentId: att.id,
              name: att.name || "attachment.pdf",
              contentType: att.contentType || "application/octet-stream",
              sizeBytes: Number(att.size || 0),
              subject: msg.subject || "(No Subject)",
              fromName: msg.from?.emailAddress?.name || msg.from?.emailAddress?.address || "Unknown",
              fromEmail: msg.from?.emailAddress?.address || "",
              receivedDateTime: msg.receivedDateTime || "",
              preview: (msg.bodyPreview || "").slice(0, 140),
            }));
          } catch {
            return [];
          }
        })
      );
      for (const list of attLists) {
        items.push(...list);
      }
    }

    items.sort((a, b) => (b.receivedDateTime || "").localeCompare(a.receivedDateTime || ""));
    return { ok: true, items: dedupeOutlookAttachments(items) };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadOutlookAttachment(
  messageId: string,
  attachmentId: string,
  filename: string
): Promise<{ ok: boolean; file?: PageSourceFileResult; error?: string }> {
  const auth = await getValidOutlookAccessToken();
  if (!auth.ok) {
    return { ok: false, error: auth.error };
  }

  try {
    const attUrl = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(
      messageId
    )}/attachments/${encodeURIComponent(attachmentId)}`;

    const res = await fetch(attUrl, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, error: `Could not download attachment (${res.status}): ${txt.slice(0, 200)}` };
    }

    const json = (await res.json()) as {
      name?: string;
      contentBytes?: string;
    };

    let bytes: Uint8Array;
    if (json.contentBytes) {
      bytes = new Uint8Array(Buffer.from(json.contentBytes, "base64"));
    } else {
      const rawRes = await fetch(`${attUrl}/$value`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (!rawRes.ok) {
        return { ok: false, error: `Could not download attachment stream (${rawRes.status}).` };
      }
      bytes = new Uint8Array(await rawRes.arrayBuffer());
    }

    const converted = await convertFileToSource({
      name: json.name || filename || "attachment.pdf",
      bytes,
    });
    return { ok: true, file: converted };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function createGraphDraft(
  payload: OutlookDraftPayload,
  accessToken: string
): Promise<OutlookDraftResult> {
  const body = {
    subject: payload.subject || "Closing Documents",
    body: {
      contentType: "Text",
      content: payload.body || "",
    },
    ...(payload.to.length > 0
      ? { toRecipients: payload.to.map((address) => ({ emailAddress: { address } })) }
      : {}),
    ...(payload.cc && payload.cc.length > 0
      ? { ccRecipients: payload.cc.map((address) => ({ emailAddress: { address } })) }
      : {}),
  };

  // POST /v1.0/me/messages ALWAYS saves a Draft in Drafts folder — never sends!
  const createRes = await fetch("https://graph.microsoft.com/v1.0/me/messages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!createRes.ok) {
    const errText = await createRes.text();
    if (/AccessDenied|Mail\.ReadWrite/i.test(errText)) {
      return {
        ok: false,
        error:
          "Microsoft 365 sign-in only granted read permission. Ask your admin to allow Mail.ReadWrite, or click Open in Desktop Outlook instead.",
      };
    }
    return {
      ok: false,
      error: `Could not create Outlook 365 draft (${createRes.status}): ${errText.slice(0, 260)}`,
    };
  }

  const created = (await createRes.json()) as { id: string; webLink?: string };

  if (payload.bytes && payload.bytes.byteLength > 0) {
    const filename = path.basename(payload.filename || "document.pdf");
    const contentType = guessMimeType(filename);

    if (payload.bytes.byteLength <= GRAPH_INLINE_ATTACHMENT_LIMIT) {
      const attRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(created.id)}/attachments`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            "@odata.type": "#microsoft.graph.fileAttachment",
            name: filename,
            contentType,
            contentBytes: Buffer.from(payload.bytes).toString("base64"),
          }),
        }
      );
      if (!attRes.ok) {
        const errText = await attRes.text();
        return {
          ok: false,
          error: `Draft created, but attaching file failed (${attRes.status}): ${errText.slice(0, 200)}`,
        };
      }
    } else if (payload.bytes.byteLength <= GRAPH_UPLOAD_SESSION_LIMIT) {
      const sessionRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(
          created.id
        )}/attachments/createUploadSession`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            AttachmentItem: {
              attachmentType: "file",
              name: filename,
              size: payload.bytes.byteLength,
              contentType,
            },
          }),
        }
      );
      if (!sessionRes.ok) {
        return {
          ok: false,
          error: `Could not start large attachment upload (${sessionRes.status}). Compress the PDF first and retry.`,
        };
      }
      const sessionJson = (await sessionRes.json()) as { uploadUrl?: string };
      if (!sessionJson.uploadUrl) {
        return { ok: false, error: "Graph upload session did not return an uploadUrl." };
      }

      const total = payload.bytes.byteLength;
      for (let start = 0; start < total; start += GRAPH_UPLOAD_CHUNK_SIZE) {
        const end = Math.min(total, start + GRAPH_UPLOAD_CHUNK_SIZE);
        const slice = payload.bytes.slice(start, end);
        const putRes = await fetch(sessionJson.uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Length": String(slice.byteLength),
            "Content-Range": `bytes ${start}-${end - 1}/${total}`,
            "Content-Type": "application/octet-stream",
          },
          body: slice,
        });
        if (!putRes.ok) {
          return {
            ok: false,
            error: `Uploading large PDF attachment failed (${putRes.status}).`,
          };
        }
      }
    } else {
      return {
        ok: false,
        error: "Attachment exceeds Outlook's 35 MB limit. Run Compress first to shrink under 25 MB.",
      };
    }
  }

  if (created.webLink) {
    await shell.openExternal(created.webLink).catch(() => {});
  }

  return {
    ok: true,
    mode: "graph",
    webLink: created.webLink,
    message: "Saved Outlook Draft with attachment (review & hit Send inside Outlook).",
  };
}

function writeTempAttachmentFile(filename?: string, bytes?: Uint8Array): string | null {
  if (!bytes || bytes.byteLength === 0) return null;
  const rawName = path.basename(filename || "document.pdf").replace(/[/\\?%*:|"<>]/g, "-");
  const safeName = rawName.toLowerCase().endsWith(".pdf") ? rawName : `${rawName}.pdf`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-mail-"));
  const tempFile = path.join(tempDir, safeName);
  fs.writeFileSync(tempFile, Buffer.from(bytes));
  return tempFile;
}

async function openMacDesktopOutlookDraft(
  payload: OutlookDraftPayload,
  tempFile: string | null
): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  if (!fs.existsSync("/Applications/Microsoft Outlook.app")) return false;

  // Try rich AppleScript draft (subject, recipients, body, attachment) in Classic Outlook
  const script = [
    "on run argv",
    "set subj to item 1 of argv",
    "set bodyTxt to item 2 of argv",
    "set toListTxt to item 3 of argv",
    "set ccListTxt to item 4 of argv",
    "set attachPath to item 5 of argv",
    'tell application "Microsoft Outlook"',
    "set msg to make new outgoing message with properties {subject:subj, plain text content:bodyTxt}",
    'if toListTxt is not "" then',
    "set AppleScript's text item delimiters to \",\"",
    "repeat with addr in text items of toListTxt",
    "set addrTrim to addr as text",
    'if addrTrim is not "" then make new recipient at msg with properties {email address:{address:addrTrim}}',
    "end repeat",
    "end if",
    'if ccListTxt is not "" then',
    "set AppleScript's text item delimiters to \",\"",
    "repeat with addr in text items of ccListTxt",
    "set addrTrim to addr as text",
    'if addrTrim is not "" then make new cc recipient at msg with properties {email address:{address:addrTrim}}',
    "end repeat",
    "end if",
    'if attachPath is not "" then',
    "make new attachment at msg with properties {file:(POSIX file attachPath)}",
    "end if",
    "open msg",
    "activate",
    "end tell",
    "end run",
  ].join("\n");

  const cleanTo = payload.to.map((s) => String(s || "").trim()).filter(Boolean);
  const cleanCc = (payload.cc || []).map((s) => String(s || "").trim()).filter(Boolean);

  try {
    await runExecFile("osascript", [
      "-e",
      script,
      payload.subject || "",
      payload.body || "",
      cleanTo.join(","),
      cleanCc.join(","),
      tempFile || "",
    ]);
    return true;
  } catch {
    // New Outlook for Mac doesn't support AppleScript outgoing messages; try direct file handoff if file present
    if (tempFile && payload.to.length === 0 && !payload.body) {
      try {
        await runExecFile("open", ["-a", "Microsoft Outlook", tempFile]);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

function findWindowsOutlookExe(): string | null {
  const candidates = [
    "C:\\Program Files\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE",
    "C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE",
    "C:\\Program Files\\Microsoft Office\\Office16\\OUTLOOK.EXE",
  ];
  for (const fp of candidates) {
    if (fs.existsSync(fp)) return fp;
  }
  return null;
}

export async function createOutlookDraft(
  payload: OutlookDraftPayload
): Promise<OutlookDraftResult> {
  const target = payload.target || "auto";
  const tempFile = writeTempAttachmentFile(payload.filename, payload.bytes);

  if (target === "cloud") {
    const auth = await getValidOutlookAccessToken();
    if (!auth.ok) {
      return {
        ok: false,
        error: "Sign in with Microsoft 365 first (click Outlook → Sign in with Microsoft 365).",
      };
    }
    return createGraphDraft(payload, auth.token);
  }

  // Try native Desktop Outlook compose window first
  if (process.platform === "darwin") {
    const openedOutlook = await openMacDesktopOutlookDraft(payload, tempFile);
    if (openedOutlook) {
      return {
        ok: true,
        mode: "desktop-outlook",
        message: "Opened new Outlook draft with your PDF attached (review & click Send).",
      };
    }
  } else if (process.platform === "win32") {
    const outlookExe = findWindowsOutlookExe();
    if (outlookExe && tempFile) {
      try {
        await runExecFile(outlookExe, ["/a", tempFile]);
        return {
          ok: true,
          mode: "desktop-outlook",
          message: "Opened Microsoft Outlook compose window with your PDF attached.",
        };
      } catch {
        // Fall through to Graph or Explorer
      }
    }
  }

  // If user is signed into Microsoft 365 and Outlook desktop AppleScript wasn't available (e.g. New Outlook for Mac),
  // create a real Graph Draft with To / Subject / Body / Attachment and pop it open!
  if (target === "auto") {
    const auth = await getValidOutlookAccessToken();
    if (auth.ok) {
      const graphRes = await createGraphDraft(payload, auth.token);
      if (graphRes.ok) return graphRes;
    }
  }

  // Fallback to Apple Mail on macOS or reveal file on disk
  if (process.platform === "darwin" && tempFile) {
    try {
      await runExecFile("open", ["-a", "Microsoft Outlook", tempFile]);
      return {
        ok: true,
        mode: "desktop-outlook",
        message: "Opened Microsoft Outlook compose window with your PDF attached.",
      };
    } catch {
      try {
        await runExecFile("open", ["-a", "Mail", tempFile]);
        return {
          ok: true,
          mode: "apple-mail",
          message: "Opened Apple Mail compose window with your PDF attached.",
        };
      } catch {
        shell.showItemInFolder(tempFile);
        return {
          ok: true,
          mode: "folder",
          message: "Prepared your PDF in Finder ready to drag into an email.",
        };
      }
    }
  }

  if (tempFile) {
    shell.showItemInFolder(tempFile);
    return {
      ok: true,
      mode: "folder",
      message: "Prepared your PDF ready to attach to an email.",
    };
  }

  return {
    ok: false,
    error: "No desktop email client opened. Sign into Microsoft 365 in Outlook Settings to open drafts directly.",
  };
}
