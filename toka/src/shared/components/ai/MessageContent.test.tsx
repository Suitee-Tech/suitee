import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MessageContent } from "./MessageContent";

describe("MessageContent", () => {
  it("renderiza tabela com caption e uma versão em cards para o mobile", () => {
    render(
      <MessageContent
        content={"| Nome | Perfil | Status |\n| --- | --- | --- |\n| Gino | admin | Ativo |"}
      />,
    );

    expect(screen.getByText("Tabela da resposta")).toBeInTheDocument();
    expect(screen.getAllByText("Nome").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Gino").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Perfil").length).toBeGreaterThan(0);
  });
});
