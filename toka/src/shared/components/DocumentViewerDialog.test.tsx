import { cleanup, render, screen } from "@testing-library/react";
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
});
