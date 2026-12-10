import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENTRA_CLIENT_ID,
  DEFAULT_ENTRA_TENANT_ID,
  buildGraphMessagesQueryUrl,
  buildOutlookAuthorizeUrl,
  formatOutlookAuthError,
  generatePkcePair,
  isUsefulDocumentAttachment,
} from "../electron/outlookLogic";

describe("outlookLogic", () => {
  it("generates PKCE verifier/challenge pairs and builds valid Entra authorize URLs without client secrets", () => {
    const pair = generatePkcePair();
    expect(pair.state.length).toBeGreaterThan(20);
    expect(pair.codeVerifier.length).toBeGreaterThan(30);
    expect(pair.codeChallenge).not.toBe(pair.codeVerifier);

    const url = new URL(
      buildOutlookAuthorizeUrl({
        tenantId: DEFAULT_ENTRA_TENANT_ID,
        clientId: DEFAULT_ENTRA_CLIENT_ID,
        redirectUri: "http://localhost:54321",
        state: pair.state,
        codeChallenge: pair.codeChallenge,
      })
    );
    expect(url.hostname).toBe("login.microsoftonline.com");
    expect(url.pathname).toContain(DEFAULT_ENTRA_TENANT_ID);
    expect(url.searchParams.get("client_id")).toBe(DEFAULT_ENTRA_CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:54321");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("builds valid Microsoft Graph queries without mixing $search and $filter/$orderby", () => {
    const emptyRes = buildGraphMessagesQueryUrl("", 20);
    expect(emptyRes.usesSearch).toBe(false);
    expect(emptyRes.url).toContain("%24filter=hasAttachments+eq+true");
    expect(emptyRes.url).toContain("%24orderby=receivedDateTime+desc");

    const keywordRes = buildGraphMessagesQueryUrl('Smith "contract" addendum', 15);
    expect(keywordRes.usesSearch).toBe(true);
    expect(keywordRes.url).toContain("%24search=");
    expect(keywordRes.url).not.toContain("%24filter=");
    expect(keywordRes.url).not.toContain("%24orderby=");
  });

  it("filters out inline email signature logos and calendar invites while keeping real documents", () => {
    expect(
      isUsefulDocumentAttachment({
        name: "Smith_Addendum.pdf",
        contentType: "application/pdf",
        isInline: false,
        size: 145000,
      })
    ).toBe(true);
    expect(
      isUsefulDocumentAttachment({
        name: "Purchase_Contract.docx",
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        isInline: false,
        size: 38000,
      })
    ).toBe(true);
    expect(
      isUsefulDocumentAttachment({
        name: "Signed_Page_4.png",
        contentType: "image/png",
        isInline: false,
        size: 420000,
      })
    ).toBe(true);

    // Signature icons & calendar invites excluded
    expect(
      isUsefulDocumentAttachment({
        name: "image001.png",
        contentType: "image/png",
        isInline: true,
        size: 42000,
      })
    ).toBe(false);
    expect(
      isUsefulDocumentAttachment({
        name: "company-logo.jpg",
        contentType: "image/jpeg",
        isInline: false,
        size: 4500,
      })
    ).toBe(false);
    expect(
      isUsefulDocumentAttachment({
        name: "invite.ics",
        contentType: "text/calendar",
        isInline: false,
        size: 2500,
      })
    ).toBe(false);
  });

  it("formats common Microsoft Entra setup errors with clear admin guidance", () => {
    const redirectErr = formatOutlookAuthError("AADSTS50011: The reply URL specified does not match");
    expect(redirectErr.error).toContain("http://localhost");
    expect(redirectErr.setupHint).toContain("Mobile and desktop applications");

    const publicClientErr = formatOutlookAuthError("AADSTS7000218: request body must contain client_secret");
    expect(publicClientErr.setupHint).toContain("Allow public client flows");
  });
});
