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
});
