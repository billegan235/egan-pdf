import { describe, expect, it, vi } from "vitest";
import { EncompassApiClient } from "../electron/encompassClient";

describe("EncompassApiClient", () => {
  it("authenticates, caches token, searches pipeline, downloads, uploads, and detects 409 loan locks", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith("/oauth2/v1/token")) {
        return new Response(JSON.stringify({ access_token: "tok_123", expires_in: 1800 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.includes("/encompass/v1/loanFolders")) {
        return new Response(JSON.stringify([{ name: "My Pipeline" }, { name: "Prospects" }]), {
          status: 200,
        });
      }

      if (url.includes("/encompass/v1/loanPipeline")) {
        const body = JSON.parse(String(init?.body || "{}"));
        if (!body.filter && (!Array.isArray(body.loanGuids) || body.loanGuids.length === 0)) {
          return new Response(
            JSON.stringify({
              summary: "Bad Request",
              details: "Either Filter or LoanGuids should be supplied.",
            }),
            { status: 400 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              loanGuid: "loan-guid-1",
              fields: {
                "Loan.LoanNumber": "2026001",
                "Loan.BorrowerName": "Smith, John",
                "Loan.LoanFolder": "My Pipeline",
                "Loan.CurrentMilestoneName": "Closing",
              },
            },
          ]),
          { status: 200 }
        );
      }

      if (url.endsWith("/encompass/v3/loans/loan-guid-1/documents")) {
        return new Response(
          JSON.stringify([
            {
              id: "doc-1",
              title: "Closing Package",
              attachments: [{ entityId: "att-1" }],
            },
          ]),
          { status: 200 }
        );
      }

      if (url.endsWith("/encompass/v3/loans/loan-guid-1/attachments")) {
        return new Response(
          JSON.stringify([
            {
              id: "att-1",
              title: "Closing Package Scan",
              fileName: "closing.pdf",
              fileSize: 102400,
            },
          ]),
          { status: 200 }
        );
      }

      if (url.endsWith("/encompass/v3/loans/loan-guid-1/attachmentDownloadUrl")) {
        const body = JSON.parse(String(init?.body || "{}"));
        if (!Array.isArray(body.attachments) || body.attachments.length === 0) {
          return new Response(
            JSON.stringify({
              code: "EFOLDER-2000",
              summary: "Bad Request",
              details: "attachments must not be null; attachments must not be empty",
            }),
            { status: 400 }
          );
        }
        return new Response(
          JSON.stringify({
            attachments: [
              {
                id: "att-1",
                url: "https://files.example.com/att-1.pdf",
                authorizationHeader: "elli-signature=test-sig",
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === "https://files.example.com/att-1.pdf") {
        const auth =
          init?.headers && !Array.isArray(init.headers)
            ? (init.headers as Record<string, string>).Authorization
            : undefined;
        if (auth !== "elli-signature=test-sig") {
          return new Response("Forbidden", { status: 403 });
        }
        return new Response(Uint8Array.from([37, 80, 68, 70]), { status: 200 });
      }

      if (url.endsWith("/encompass/v3/loans/loan-guid-1/attachmentUploadUrl")) {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.assignTo) {
          return new Response("Loan is currently locked by another user", { status: 409 });
        }
        return new Response(
          JSON.stringify({
            attachmentId: "att-new-1",
            mediaUrl: "https://upload.example.com/put-target",
          }),
          { status: 200 }
        );
      }

      if (url === "https://upload.example.com/put-target") {
        return new Response("", { status: 200 });
      }

      return new Response("Not Found", { status: 404 });
    });

    const client = new EncompassApiClient(fetchMock as unknown as typeof fetch);
    client.setCredentials({
      clientId: "cid",
      clientSecret: "csec",
      instanceId: "BE12345",
      username: "lo_user",
      password: "pw",
    });

    const testRes = await client.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.folders).toEqual(["My Pipeline", "Prospects"]);

    const pipeRes = await client.searchPipeline({ folder: "My Pipeline", query: "Smith" });
    expect(pipeRes.ok).toBe(true);
    expect(pipeRes.loans[0].loanNumber).toBe("2026001");

    // Searching with All Folders + blank query must still supply a valid match-all Filter
    const allRes = await client.searchPipeline({ folder: "ALL", query: "" });
    expect(allRes.ok).toBe(true);
    expect(allRes.loans).toHaveLength(1);

    const efRes = await client.listEfolder("loan-guid-1");
    expect(efRes.ok).toBe(true);
    expect(efRes.attachments[0].documentTitle).toBe("Closing Package");

    const dlRes = await client.downloadAttachment("loan-guid-1", "att-1");
    expect(dlRes.ok).toBe(true);
    expect(Array.from(dlRes.bytes ?? [])).toEqual([37, 80, 68, 70]);

    // Assigned upload hits 409 lock -> returns locked: true
    const lockedRes = await client.uploadAttachment({
      loanGuid: "loan-guid-1",
      title: "Updated Closing",
      filename: "updated.pdf",
      bytes: Uint8Array.from([1, 2, 3]),
      documentId: "doc-1",
    });
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.locked).toBe(true);

    // Fallback unassigned upload succeeds
    const unassignedRes = await client.uploadAttachment({
      loanGuid: "loan-guid-1",
      title: "Updated Closing",
      filename: "updated.pdf",
      bytes: Uint8Array.from([1, 2, 3]),
    });
    expect(unassignedRes.ok).toBe(true);
    expect(unassignedRes.attachmentId).toBe("att-new-1");

    // Token endpoint should only be called once due to caching
    const tokenCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/oauth2/v1/token"));
    expect(tokenCalls).toHaveLength(1);
  });

  it("refreshes the Encompass token automatically and retries once on 401 upload URL errors", async () => {
    let tokenIssueCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith("/oauth2/v1/token")) {
        tokenIssueCount += 1;
        return new Response(
          JSON.stringify({ access_token: `tok_${tokenIssueCount}`, expires_in: 1800 }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.endsWith("/encompass/v3/loans/loan-401/attachmentUploadUrl")) {
        const auth = new Headers(init?.headers).get("Authorization");
        if (auth === "Bearer tok_1") {
          return new Response("", { status: 401 });
        }
        return new Response(
          JSON.stringify({
            attachmentId: "att-after-refresh",
            uploadUrl: "https://upload.example.com/retried",
          }),
          { status: 200 }
        );
      }

      if (url === "https://upload.example.com/retried") {
        return new Response("", { status: 200 });
      }

      return new Response("Not Found", { status: 404 });
    });

    const client = new EncompassApiClient(fetchMock as unknown as typeof fetch);
    client.setCredentials({
      clientId: "cid",
      clientSecret: "csec",
      instanceId: "BE12345",
      username: "lo_user",
      password: "pw",
    });

    const res = await client.uploadAttachment({
      loanGuid: "loan-401",
      title: "Signed Note",
      filename: "signed-note.pdf",
      bytes: Uint8Array.from([1, 2, 3]),
      documentId: "doc-existing",
    });

    expect(res.ok).toBe(true);
    expect(res.attachmentId).toBe("att-after-refresh");
    expect(tokenIssueCount).toBe(2);
  });

  it("creates a new eFolder document placeholder first and assigns its documentId before requesting upload URL", async () => {
    let seenAssignTo: { entityType?: string; entityId?: string; entityName?: string } | undefined;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith("/oauth2/v1/token")) {
        return new Response(JSON.stringify({ access_token: "tok_newdoc", expires_in: 1800 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.includes("/encompass/v1/loans/loan-newdoc/documents")) {
        const body = JSON.parse(String(init?.body || "{}"));
        expect(body.title).toBe("Signed Addendum");
        expect(body.applicationId).toBe("All");
        return new Response(JSON.stringify({ documentId: "doc-new-99", title: body.title }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.endsWith("/encompass/v3/loans/loan-newdoc/attachmentUploadUrl")) {
        const body = JSON.parse(String(init?.body || "{}"));
        seenAssignTo = body.assignTo;
        return new Response(
          JSON.stringify({
            attachmentId: "att-newdoc-1",
            uploadUrl: "https://upload.example.com/newdoc",
          }),
          { status: 200 }
        );
      }

      if (url === "https://upload.example.com/newdoc") {
        return new Response("", { status: 200 });
      }

      return new Response("Not Found", { status: 404 });
    });

    const client = new EncompassApiClient(fetchMock as unknown as typeof fetch);
    client.setCredentials({
      clientId: "cid",
      clientSecret: "csec",
      instanceId: "BE12345",
      username: "lo_user",
      password: "pw",
    });

    const res = await client.uploadAttachment({
      loanGuid: "loan-newdoc",
      title: "Signed Addendum",
      filename: "addendum.pdf",
      bytes: Uint8Array.from([4, 5, 6]),
      documentName: "Signed Addendum",
    });

    expect(res.ok).toBe(true);
    expect(res.attachmentId).toBe("att-newdoc-1");
    expect(seenAssignTo).toEqual({ entityType: "Document", entityId: "doc-new-99" });
  });
});
