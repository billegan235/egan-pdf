import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  classifyFileExtension,
  convertDocxBufferToHtml,
  convertRtfFallbackToHtml,
  convertTxtBufferToHtml,
  wrapHtmlForPdfPrint,
} from "../electron/converterLogic";

/** Creates a minimal valid ZIP archive (STORE method) for building real .docx test buffers. */
function makeZipBuffer(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const dataBuf = Buffer.from(entry.content, "utf8");
    const crc = zlib.crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // STORE
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc >>> 0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc >>> 0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, dataBuf);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function makeMinimalDocx(paragraphText: string): Buffer {
  return makeZipBuffer([
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    },
    {
      name: "word/document.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p>
  </w:body>
</w:document>`,
    },
  ]);
}

describe("converterLogic", () => {
  it("classifies all supported document and image extensions", () => {
    expect(classifyFileExtension("Disclosure.PDF")).toBe("pdf");
    expect(classifyFileExtension("Contract.docx")).toBe("docx");
    expect(classifyFileExtension("Legacy.doc")).toBe("doc");
    expect(classifyFileExtension("Notes.rtf")).toBe("rtf");
    expect(classifyFileExtension("Readme.txt")).toBe("txt");
    expect(classifyFileExtension("IMG_4012.HEIC")).toBe("heic");
    expect(classifyFileExtension("Scan.heif")).toBe("heic");
    expect(classifyFileExtension("ID.jpg")).toBe("image-direct");
    expect(classifyFileExtension("Signature.PNG")).toBe("image-direct");
    expect(classifyFileExtension("Pic.webp")).toBe("image-convert");
    expect(classifyFileExtension("Fax.tiff")).toBe("image-convert");
    expect(classifyFileExtension("Page.bmp")).toBe("image-convert");
    expect(classifyFileExtension("Anim.gif")).toBe("image-convert");
    expect(classifyFileExtension("archive.zip")).toBe("unsupported");
  });

  it("escapes plain text safely inside print-ready HTML", () => {
    const html = convertTxtBufferToHtml(Buffer.from("Line 1 <script>alert(1)</script>"), "Notes");
    expect(html).toContain("@page");
    expect(html).toContain("size: letter");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("converts a real .docx buffer into styled HTML via mammoth", async () => {
    const docx = makeMinimalDocx("Signed Letter of Explanation 2026");
    const html = await convertDocxBufferToHtml(docx, "LOE");
    expect(html).toContain("<title>LOE</title>");
    expect(html).toContain("Signed Letter of Explanation 2026");
  });

  it("wraps HTML and extracts text from RTF fallback", () => {
    const rtf = Buffer.from("{\\rtf1\\ansi Hello \\b Borrower\\b0\\par Next Line}");
    const html = convertRtfFallbackToHtml(rtf, "Letter");
    expect(html).toContain("Hello");
    expect(html).toContain("Borrower");
    expect(wrapHtmlForPdfPrint("<p>Hi</p>")).toContain("size: letter");
  });
});
