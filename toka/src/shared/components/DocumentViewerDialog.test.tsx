import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./ExpandableSidePanel", () => ({
  ExpandableSidePanel: ({
    open,
    children,
  }: {
    open: boolean;
    children: ReactNode;
  }) => (open ? <div>{children}</div> : null),
}));

import { DocumentViewerDialog } from "./DocumentViewerDialog";

type RuntimeEnvGlobal = typeof globalThis & {
  __TOCA_ENV__?: Record<string, string | undefined>;
};

const runtimeGlobal = globalThis as RuntimeEnvGlobal;
const originalRuntimeEnv = runtimeGlobal.__TOCA_ENV__;

beforeEach(() => {
  runtimeGlobal.__TOCA_ENV__ = {
    VITE_SUPABASE_URL: "http://localhost:54321",
  };
});

afterEach(() => {
  cleanup();
  runtimeGlobal.__TOCA_ENV__ = originalRuntimeEnv;
});

describe("DocumentViewerDialog media URLs", () => {
  it("normalizes Supabase image URLs inside the central viewer", () => {
    render(
      <DocumentViewerDialog
        open
        onOpenChange={vi.fn()}
        url="http://host.docker.internal:54321/storage/v1/object/sign/toca-documents/image.png?token=abc"
        title="Imagem assinada"
        contentType="image/png"
      />,
    );

    expect(screen.getByRole("img", { name: "Imagem assinada" })).toHaveAttribute(
      "src",
      "http://localhost:54321/storage/v1/object/sign/toca-documents/image.png?token=abc",
    );
  });

  it("does not render a raw authenticated Storage URL", () => {
    render(
      <DocumentViewerDialog
        open
        onOpenChange={vi.fn()}
        url="http://localhost:54321/storage/v1/object/authenticated/toca-documents/private.png"
        title="Imagem privada"
        contentType="image/png"
      />,
    );

    expect(
      screen.queryByRole("img", { name: "Imagem privada" }),
    ).not.toBeInTheDocument();
  });

  // O comprovante aparecia como "formato não identificado" mesmo existindo: a
  // detecção buscava a URL sem a autenticação que a API usa, o backend
  // respondia 403/404 e o viewer concluía que o tipo era desconhecido.
  it("detecta o formato de uma URL da própria API com a autenticação da sessão", async () => {
    localStorage.setItem("current_company_id", "tenant-1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );

    // Sem `contentType`: é o caminho em que o viewer precisa detectar sozinho.
    render(
      <DocumentViewerDialog
        open
        onOpenChange={vi.fn()}
        url={`${window.location.origin}/api/v1/proofs/content/abc`}
        title="Arquivo de comprovante"
      />,
    );

    // Mesma cautela do teste externo: mira a chamada do comprovante, não a
    // primeira da árvore.
    await waitFor(() =>
      expect(fetchSpy.mock.calls.some(([target]) => String(target).includes("/proofs/content/"))).toBe(true),
    );
    const apiCall = fetchSpy.mock.calls.find(([target]) => String(target).includes("/proofs/content/"))!;
    const init = apiCall[1] as RequestInit;
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["X-Tenant-Id"]).toBe("tenant-1");
    localStorage.removeItem("current_company_id");
  });

  it("não envia credenciais nem tenant a um domínio externo", async () => {
    localStorage.setItem("current_company_id", "tenant-1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );

    render(
      <DocumentViewerDialog
        open
        onOpenChange={vi.fn()}
        // Sem extensão reconhecível: é o caso em que o viewer precisa detectar
        // o formato por conta própria. Com sufixo `.pdf` ele resolveria pelo
        // nome e nem chegaria a buscar o arquivo.
        url="https://drive.google.com/file/d/abc123/view"
        title="Comprovante externo"
      />,
    );

    // Localiza a chamada do próprio comprovante: outras partes da árvore também
    // usam fetch, e assumir a primeira tornaria o teste dependente de ordem.
    await waitFor(() =>
      expect(fetchSpy.mock.calls.some(([target]) => String(target).includes("drive.google.com"))).toBe(true),
    );
    const externalCall = fetchSpy.mock.calls.find(([target]) => String(target).includes("drive.google.com"))!;
    const init = externalCall[1] as RequestInit;
    // Vazar cookie/tenant para terceiro seria um problema, e o provedor não usa.
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>)["X-Tenant-Id"]).toBeUndefined();
    localStorage.removeItem("current_company_id");
  });
});
