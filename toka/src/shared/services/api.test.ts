import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizeStorageUrl, toGatewayUrl } from "./api";

type RuntimeEnvGlobal = typeof globalThis & {
  __TOCA_ENV__?: Record<string, string | undefined>;
};

const runtimeGlobal = globalThis as RuntimeEnvGlobal;
const originalRuntimeEnv = runtimeGlobal.__TOCA_ENV__;

beforeEach(() => {
  runtimeGlobal.__TOCA_ENV__ = {
    VITE_SUPABASE_URL: "https://project.supabase.co",
  };
});

afterEach(() => {
  runtimeGlobal.__TOCA_ENV__ = originalRuntimeEnv;
});

describe("normalizeStorageUrl", () => {
  it("rewrites host.docker.internal to the public Supabase origin and preserves the signed path", () => {
    const internalUrl =
      "http://host.docker.internal:54321/storage/v1/object/sign/toca-documents/file.pdf?token=abc123#page=2";
    const expected =
      "https://project.supabase.co/storage/v1/object/sign/toca-documents/file.pdf?token=abc123#page=2";

    expect(normalizeStorageUrl(internalUrl)).toBe(expected);
    expect(toGatewayUrl(internalUrl)).toBe(expected);
  });

  it("does not send normalized local Supabase Storage URLs through the API gateway", () => {
    runtimeGlobal.__TOCA_ENV__ = {
      VITE_SUPABASE_URL: "http://localhost:54321",
    };
    const internalUrl =
      "http://host.docker.internal:54321/storage/v1/object/sign/toca-documents/file.pdf?token=abc";
    const expected =
      "http://localhost:54321/storage/v1/object/sign/toca-documents/file.pdf?token=abc";

    expect(toGatewayUrl(internalUrl)).toBe(expected);
    expect(toGatewayUrl(internalUrl)).not.toContain("localhost:8080/api");
  });

  it("preserves a Supabase Storage URL that already uses the configured local public origin", () => {
    runtimeGlobal.__TOCA_ENV__ = {
      VITE_SUPABASE_URL: "http://localhost:54321",
    };
    const publicUrl =
      "http://localhost:54321/storage/v1/object/public/toca-avatars/avatar.png";

    expect(normalizeStorageUrl(publicUrl)).toBe(publicUrl);
    expect(toGatewayUrl(publicUrl)).toBe(publicUrl);
  });

  it("resolves a relative Storage URL against the public Supabase origin", () => {
    const relativeUrl =
      "/storage/v1/object/sign/toca-documents/file.pdf?token=abc#page=2";
    const expected =
      "https://project.supabase.co/storage/v1/object/sign/toca-documents/file.pdf?token=abc#page=2";

    expect(normalizeStorageUrl(relativeUrl)).toBe(expected);
    expect(toGatewayUrl(relativeUrl)).toBe(expected);
  });

  it("rebases loopback Storage origins that do not match the configured public origin", () => {
    const loopbackUrl =
      "http://127.0.0.1:54321/storage/v1/object/public/toca-avatars/avatar.png";

    expect(normalizeStorageUrl(loopbackUrl)).toBe(
      "https://project.supabase.co/storage/v1/object/public/toca-avatars/avatar.png",
    );
  });

  it("rejects raw authenticated Storage routes that cannot be rendered without headers", () => {
    const privateUrl =
      "https://project.supabase.co/storage/v1/object/authenticated/toca-documents/file.pdf";

    expect(normalizeStorageUrl(privateUrl)).toBe("");
    expect(toGatewayUrl(privateUrl)).toBe("");
  });

  it("does not rewrite non-Storage URLs from host.docker.internal", () => {
    const internalApiUrl = "http://host.docker.internal:8086/api/v1/documents/document-1";

    expect(normalizeStorageUrl(internalApiUrl)).toBe(internalApiUrl);
  });

  it.each([
    "https://another-project.supabase.co/storage/v1/object/sign/toca-documents/file.pdf?token=abc",
    "https://host.docker.internal.example.com/storage/v1/object/sign/toca-documents/file.pdf?token=abc",
  ])("does not rewrite a non-matching Storage URL: %s", (url) => {
    expect(normalizeStorageUrl(url)).toBe(url);
  });

  it("leaves the internal URL untouched when the public Supabase URL is invalid", () => {
    const internalUrl =
      "http://host.docker.internal:54321/storage/v1/object/sign/toca-documents/file.pdf?token=abc";

    runtimeGlobal.__TOCA_ENV__ = { VITE_SUPABASE_URL: "not a URL" };
    expect(normalizeStorageUrl(internalUrl)).toBe(internalUrl);
  });
});
