import { describe, expect, it, vi } from "vitest";
import {
  escapeCsvCell,
  escapeHtml,
  openSafeExternalUrl,
  safeCssColor,
  safeCssIdentifier,
  safeExternalUrl,
  safeQrCodeSrc,
  safeRasterDataUri,
} from "./sanitizeHtmlUrl";

describe("sanitizeHtmlUrl", () => {
  it("escapes HTML special characters", () => {
    expect(escapeHtml(`<script>alert("x&'y")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&amp;&#39;y&quot;)&lt;/script&gt;",
    );
  });

  it("neutralizes spreadsheet formula prefixes in CSV cells", () => {
    expect(escapeCsvCell("=cmd|' /C calc'!A0")).toBe(`"'=cmd|' /C calc'!A0"`);
    expect(escapeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(escapeCsvCell("-10")).toBe(`"'-10"`);
    expect(escapeCsvCell("@SUM(1,1)")).toBe(`"'@SUM(1,1)"`);
    expect(escapeCsvCell("Valor normal")).toBe(`"Valor normal"`);
    expect(escapeCsvCell(`Texto "citado"`)).toBe(`"Texto ""citado"""`);
  });

  it("permits only http(s), optional blob, and single-slash relative URLs", () => {
    expect(safeExternalUrl("https://suitee.com.br/doc?a=1")).toBe("https://suitee.com.br/doc?a=1");
    expect(safeExternalUrl("http://localhost:54324")).toBe("http://localhost:54324");
    expect(safeExternalUrl("https://suitee.com.br/")).toBe("https://suitee.com.br/");
    expect(safeExternalUrl("/privacy")).toBe("/privacy");
    const sameOriginBlob = `blob:${window.location.origin}/123`;
    expect(safeExternalUrl(sameOriginBlob, { allowBlob: true })).toBe(sameOriginBlob);
    expect(safeExternalUrl("blob:https://evil.example.com/123", { allowBlob: true })).toBeUndefined();

    expect(safeExternalUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeExternalUrl("JAVASCRIPT:alert(1)")).toBeUndefined();
    expect(safeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(safeExternalUrl("//evil.example.com")).toBeUndefined();
    expect(safeExternalUrl("/\\evil.example.com")).toBeUndefined();
    expect(safeExternalUrl("/privacy", { allowRelative: false })).toBeUndefined();
  });

  it("rejects SVG data URIs while preserving raster image URIs", () => {
    expect(safeRasterDataUri("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(safeRasterDataUri("data:image/svg+xml,<svg/>")).toBeUndefined();
    expect(safeRasterDataUri("data:image/svg+xml;base64,PHN2Zz4=")).toBeUndefined();
    expect(safeRasterDataUri("data:text/html;base64,AAAA")).toBeUndefined();
  });

  it("converts QR SVGs into stripped image data URIs and rejects script/XSS data URIs", () => {
    const svg = '<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onload="x()" width="10" height="10"/></svg>';
    const src = safeQrCodeSrc(svg);
    expect(src?.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    const decoded = decodeURIComponent(src!.split(",")[1]);
    expect(decoded).not.toContain("<script");
    expect(decoded).not.toContain("onload");
    expect(safeQrCodeSrc("data:image/svg+xml;base64,PHN2Zz4=")).toBeUndefined();
    expect(safeQrCodeSrc("AAAA")).toBe("data:image/png;base64,AAAA");
  });

  it("validates CSS color and identifier values for inline style tags", () => {
    expect(safeCssColor("#1c905b")).toBe("#1c905b");
    expect(safeCssColor("hsl(160 80% 35%)")).toBe("hsl(160 80% 35%)");
    expect(safeCssColor("red;}</style><script>alert(1)</script>", "#000")).toBe("#000");
    expect(safeCssColor("url(https://evil.example)", "")).toBe("");
    expect(safeCssIdentifier("chart-1<script>")).toBe("chart-1script");
  });

  it("opens only sanitized URLs with noopener,noreferrer", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    expect(openSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();

    expect(openSafeExternalUrl("https://suitee.com.br")).toBe(true);
    expect(openSpy).toHaveBeenCalledWith("https://suitee.com.br", "_blank", "noopener,noreferrer");
    openSpy.mockRestore();
  });
});
