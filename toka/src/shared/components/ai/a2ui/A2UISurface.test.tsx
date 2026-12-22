import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { A2UISurface } from "./A2UISurface";
import { buildA2UISurfacesFromEnvelopes, parseSuiteeA2UIFences, suiteeCardsToA2UIEnvelopes } from "./adapter";
import { parseSuiteeCards } from "../components/chatParsers";
import { sanitizeConversationPreview } from "../hooks/useAIChatHistory";
import { isA2UIEnabled, parseA2UIEnvelope, A2UI_PROTOCOL_VERSION, SUITE_CATALOG_ID } from "./protocol";
import { applyEnvelopeToSurfaces, useA2UISurfaces } from "./useA2UISurfaces";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("A2UI v1.0 Protocol Conformance & Native Surface Renderer", () => {
  it("validates official createSurface, updateComponents, updateDataModel, and deleteSurface envelopes", () => {
    const createEnv = {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: "demo-1",
      createSurface: { surfaceId: "demo-1", catalogId: SUITE_CATALOG_ID, title: "Painel Sintético" },
    };
    const compsEnv = {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: "demo-1",
      updateComponents: {
        surfaceId: "demo-1",
        components: [
          { id: "root", component: "Column", children: ["kpi", "cpf", "input_titulo", "btn"] },
          { id: "kpi", component: "SuiteeMetricCard", label: "Métrica Sintética", value: { "@path": "/kpis/valor" }, tone: "ok" },
          { id: "cpf", component: "SuiteeSensitiveField", label: "CPF", value: { "@path": "/cliente/cpf" }, tier: "always_masked" },
          { id: "input_titulo", component: "TextField", label: "Título", valuePath: "/form/titulo" },
          { id: "btn", component: "Button", label: "Confirmar", action: { name: "spike.run", contextPath: "/form" } },
        ],
      },
    };
    const dataEnv = {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: "demo-1",
      updateDataModel: {
        surfaceId: "demo-1",
        data: {
          kpis: { valor: "R$ 99.000" },
          cliente: { cpf: "***.***.000-00" },
          form: { titulo: "Simulação Inicial" },
        },
      },
    };
    const deleteEnv = {
      version: A2UI_PROTOCOL_VERSION,
      catalogId: SUITE_CATALOG_ID,
      surfaceId: "demo-1",
      deleteSurface: { surfaceId: "demo-1" },
    };

    expect(parseA2UIEnvelope(createEnv)).not.toBeNull();
    expect(parseA2UIEnvelope(compsEnv)).not.toBeNull();
    expect(parseA2UIEnvelope(dataEnv)).not.toBeNull();
    expect(parseA2UIEnvelope(deleteEnv)).not.toBeNull();

    let state = applyEnvelopeToSurfaces({}, createEnv);
    state = applyEnvelopeToSurfaces(state, compsEnv);
    state = applyEnvelopeToSurfaces(state, dataEnv);
    expect(state["demo-1"]).toBeDefined();
    expect(state["demo-1"].dataModel.kpis).toEqual({ valor: "R$ 99.000" });

    state = applyEnvelopeToSurfaces(state, deleteEnv);
    expect(state["demo-1"]).toBeUndefined();
  });

  it("rejects unlisted components, custom dialects, and version drift", () => {
    expect(
      parseA2UIEnvelope({
        version: "0.8",
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "s1",
        deleteSurface: { surfaceId: "s1" },
      }),
    ).toBeNull();

    expect(
      parseA2UIEnvelope({
        version: A2UI_PROTOCOL_VERSION,
        catalogId: "untrusted.catalog",
        surfaceId: "s1",
        createSurface: { surfaceId: "s1", catalogId: "untrusted.catalog" },
      }),
    ).toBeNull();

    expect(
      parseA2UIEnvelope({
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "s1",
        updateComponents: {
          surfaceId: "s1",
          components: [{ id: "bad", component: "RawHtmlScript" }],
        },
      }),
    ).toBeNull();
  });

  it("supports reactive @path binding and bidirectional action dispatch", () => {
    const { result } = renderHook(() => useA2UISurfaces());
    const onAction = vi.fn();

    act(() => {
      result.current.dispatchEnvelopes([
        {
          version: A2UI_PROTOCOL_VERSION,
          catalogId: SUITE_CATALOG_ID,
          surfaceId: "s-react",
          createSurface: { surfaceId: "s-react", catalogId: SUITE_CATALOG_ID, title: "Simulador" },
        },
        {
          version: A2UI_PROTOCOL_VERSION,
          catalogId: SUITE_CATALOG_ID,
          surfaceId: "s-react",
          updateComponents: {
            surfaceId: "s-react",
            components: [
              { id: "root", component: "Column", children: ["field", "cpf", "act"] },
              { id: "field", component: "TextField", label: "Título", valuePath: "/sim/titulo" },
              { id: "cpf", component: "SuiteeSensitiveField", label: "Documento", value: { "@path": "/sim/cpf" }, tier: "always_masked" },
              { id: "act", component: "Button", label: "Disparar", action: { name: "spike.submit", contextPath: "/sim" } },
            ],
          },
        },
        {
          version: A2UI_PROTOCOL_VERSION,
          catalogId: SUITE_CATALOG_ID,
          surfaceId: "s-react",
          updateDataModel: {
            surfaceId: "s-react",
            data: { sim: { titulo: "Inicial", cpf: "***.***.000-00" } },
          },
        },
      ]);
    });

    const { rerender } = render(
      <MemoryRouter>
        <A2UISurface
          surface={result.current.surfaces["s-react"]}
          onUpdateData={result.current.updateDataValue}
          onAction={onAction}
        />
      </MemoryRouter>,
    );

    const input = screen.getByDisplayValue("Inicial");
    fireEvent.change(input, { target: { value: "Atualizado" } });

    rerender(
      <MemoryRouter>
        <A2UISurface
          surface={result.current.surfaces["s-react"]}
          onUpdateData={result.current.updateDataValue}
          onAction={onAction}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Disparar" }));
    expect(onAction).toHaveBeenCalledWith({
      surfaceId: "s-react",
      componentId: "act",
      actionName: "spike.submit",
      context: { titulo: "Atualizado", cpf: "***.***.000-00" },
    });
    expect(screen.getByText("***.***.000-00")).toBeInTheDocument();
  });

  it("enables A2UI by default, promotes suitee_cards into rich SuiteePropertyCard surfaces, and supports collapse/dismiss", () => {
    localStorage.removeItem("suitee.ai.a2ui");
    expect(isA2UIEnabled()).toBe(true);
    localStorage.setItem("suitee.ai.a2ui", "0");
    expect(isA2UIEnabled()).toBe(false);
    localStorage.removeItem("suitee.ai.a2ui");

    const envs = suiteeCardsToA2UIEnvelopes("msg-10-cards-0", {
      title: "Leads ativos",
      items: [
        {
          key: "lead-1",
          title: "Maria Clara",
          subtitle: "Em atendimento",
          badges: ["Quente"],
          status_color: "green",
          open_path: "/leads/lead-1",
          copy: "(**) ****-7766",
          action_prompt: "Resumir próximos passos",
          details: [{ label: "Telefone", value: "***7766" }],
        },
      ],
    });
    expect(envs).toHaveLength(2);
    const surfaces = buildA2UISurfacesFromEnvelopes(envs);
    expect(surfaces).toHaveLength(1);

    const onAction = vi.fn();
    const onOpenPath = vi.fn();
    const onDismiss = vi.fn();
    render(
      <MemoryRouter>
        <A2UISurface
          surface={surfaces[0]}
          conversationId="conv-1"
          revealablePii={[{ token: "«PII:FONE:1»", kind: "phone", masked: "***7766" }]}
          onUpdateData={vi.fn()}
          onAction={onAction}
          onOpenPath={onOpenPath}
          onDismiss={onDismiss}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Leads ativos")).toBeInTheDocument();
    expect(screen.getByText("Maria Clara")).toBeInTheDocument();
    expect(screen.getByText("Quente")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revelar contato" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir ficha" }));
    expect(onOpenPath).toHaveBeenCalledWith("/leads/lead-1");

    fireEvent.click(screen.getByRole("button", { name: "Analisar" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        actionName: "send_prompt",
        context: { prompt: "Resumir próximos passos" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Recolher bloco interativo" }));
    expect(screen.queryByText("Maria Clara")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expandir bloco interativo" }));
    expect(screen.getByText("Maria Clara")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ocultar bloco interativo" }));
    expect(onDismiss).toHaveBeenCalledWith("msg-10-cards-0");
  });

  it("extracts valid suitee_a2ui Markdown fences and leaves invalid fences untouched", () => {
    const valid =
      "Resumo.\n\n```suitee_a2ui\n" +
      '[{"version":"1.0","catalogId":"suitee.imob.v1","surfaceId":"m-1","createSurface":{"surfaceId":"m-1","catalogId":"suitee.imob.v1","title":"Painel"}}]' +
      "\n```";
    const parsedValid = parseSuiteeA2UIFences(valid);
    expect(parsedValid.envelopes).toHaveLength(1);
    expect(parsedValid.cleaned).toBe("Resumo.");

    const invalid = "Aviso.\n\n```suitee_a2ui\n{\"bad\":true}\n```";
    const parsedInvalid = parseSuiteeA2UIFences(invalid);
    expect(parsedInvalid.envelopes).toHaveLength(0);
    expect(parsedInvalid.cleaned).toContain("```suitee_a2ui");
  });

  it("rejects empty components or malformed SuiteeMetricCard and renders both subtitle and price with inline copy", () => {
    expect(
      parseA2UIEnvelope({
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "s-empty",
        updateComponents: { surfaceId: "s-empty", components: [] },
      }),
    ).toBeNull();

    expect(
      parseA2UIEnvelope({
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "s-metric",
        updateComponents: {
          surfaceId: "s-metric",
          components: [{ id: "m1", component: "SuiteeMetricCard", label: "Sem valor" }],
        },
      }),
    ).toBeNull();

    const surfaces = buildA2UISurfacesFromEnvelopes([
      {
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "prop-1",
        createSurface: { surfaceId: "prop-1", catalogId: SUITE_CATALOG_ID, title: "Resumo" },
      },
      {
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "prop-1",
        updateComponents: {
          surfaceId: "prop-1",
          components: [
            { id: "root", component: "Column", children: ["card1", "picker1", "slider1"] },
            {
              id: "card1",
              component: "SuiteePropertyCard",
              title: "Cobertura Jardins",
              subtitle: "3 suítes · 180m²",
              price: "R$ 1.850.000",
              copy: "Ref: CJ-10",
            },
            {
              id: "picker1",
              component: "ChoicePicker",
              label: "Prioridade",
              valuePath: "/filtros/prioridade",
              options: ["Alta", "Normal"],
            },
            {
              id: "slider1",
              component: "Slider",
              label: "Desconto (%)",
              valuePath: "/filtros/desconto",
              min: 0,
              max: 20,
            },
          ],
        },
      },
      {
        version: A2UI_PROTOCOL_VERSION,
        catalogId: SUITE_CATALOG_ID,
        surfaceId: "prop-1",
        updateDataModel: {
          surfaceId: "prop-1",
          data: { filtros: { prioridade: "Alta", desconto: 5 } },
        },
      },
    ]);

    const onAction = vi.fn();
    render(
      <MemoryRouter>
        <A2UISurface surface={surfaces[0]} onUpdateData={vi.fn()} onAction={onAction} />
      </MemoryRouter>,
    );

    expect(screen.getByText("3 suítes · 180m²")).toBeInTheDocument();
    expect(screen.getByText("R$ 1.850.000")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Prioridade" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Desconto (%)" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    expect(screen.getByRole("button", { name: "Copiado" })).toBeInTheDocument();
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        actionName: "copy",
        context: expect.objectContaining({ inlineFeedback: true }),
      }),
    );
  });

  it("promotes shorthand SuiteeMetricCard with title/subtitle/success tone and strips bare-array suitee_cards", () => {
    const rawA2UI = [
      "Indicadores:",
      "```suitee_a2ui",
      JSON.stringify([
        {
          type: "SuiteeMetricCard",
          props: {
            title: "Contratos Ativos",
            value: "5",
            subtitle: "Soma: R$ 8.210.000,00",
            tone: "success",
          },
        },
        {
          type: "SuiteeMetricCard",
          props: {
            title: "Taxa de Conversão",
            value: "83%",
            subtitle: "5 fechados",
            tone: "ok",
          },
        },
      ]),
      "```",
    ].join("\n");

    const parsedA2UI = parseSuiteeA2UIFences(rawA2UI, "shorthand");
    expect(parsedA2UI.cleaned).toBe("Indicadores:");
    const surfaces = buildA2UISurfacesFromEnvelopes(parsedA2UI.envelopes);
    expect(surfaces).toHaveLength(1);

    render(
      <MemoryRouter>
        <A2UISurface surface={surfaces[0]} onUpdateData={vi.fn()} onAction={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Contratos Ativos")).toBeInTheDocument();
    expect(screen.getByText("Soma: R$ 8.210.000,00")).toBeInTheDocument();
    expect(screen.getByText("83%")).toBeInTheDocument();

    const rawCards = [
      "Veja:",
      "```suitee_cards",
      JSON.stringify([
        {
          id: "p1",
          title: "Casa Jardins",
          subtitle: "Jardins",
          price: "R$ 2.500.000",
          type: "Casa",
          status_color: "green",
          open_path: "/imoveis/p1",
        },
      ]),
      "```",
    ].join("\n");
    const parsedCards = parseSuiteeCards(rawCards);
    expect(parsedCards.cleaned).toBe("Veja:");
    expect(parsedCards.blocks).toHaveLength(1);
    expect(parsedCards.blocks[0].items[0].title).toBe("Casa Jardins");
    expect(parsedCards.blocks[0].items[0].open_path).toBe("/imoveis/p1");
    expect(parsedCards.blocks[0].items[0].metadata?.[0]?.value).toBe("R$ 2.500.000");
  });

  it("strips Markdown syntax in conversation history previews while preserving masked PII stars", () => {
    const raw = "### **Resumo Financeiro** | Saldo: R$ 100 | [Abrir](/financeiro/repasses) | Tel ***5432";
    expect(sanitizeConversationPreview(raw)).toBe("Resumo Financeiro Saldo: R$ 100 Abrir Tel ***5432");

    const inlineLegacy = "# Comparação de imóveis ## Resumo O sistema retornou **apenas 1 imóvel**.";
    expect(sanitizeConversationPreview(inlineLegacy)).toBe(
      "Comparação de imóveis Resumo O sistema retornou apenas 1 imóvel.",
    );

    const truncatedFence = "Texto limpo.\n```suitee_a2ui\n[{\"version\":\"1.0\"";
    expect(sanitizeConversationPreview(truncatedFence)).toBe("Texto limpo.");
  });

  it("parses and renders fin-dash-1 Tabs with tabs/children and structured List items", () => {
    const finDash = [
      "### Resumo",
      "",
      "```suitee_a2ui",
      JSON.stringify([
        {
          version: "1.0",
          catalogId: "suitee.imob.v1",
          surfaceId: "fin-dash-1",
          createSurface: {
            surfaceId: "fin-dash-1",
            catalogId: "suitee.imob.v1",
            title: "Dashboard financeiro",
          },
        },
        {
          version: "1.0",
          catalogId: "suitee.imob.v1",
          surfaceId: "fin-dash-1",
          updateComponents: {
            surfaceId: "fin-dash-1",
            components: [
              { id: "root", component: "Column", children: ["kpis", "div1", "tabs"] },
              { id: "kpis", component: "Row", children: ["m1"] },
              {
                id: "m1",
                component: "SuiteeMetricCard",
                label: "Recebido no período",
                value: "R$ 2.700.000,00",
                change: "1 cobrança paga",
                tone: "ok",
              },
              { id: "div1", component: "Divider" },
              {
                id: "tabs",
                component: "Tabs",
                tabs: [
                  { label: "Fluxo de caixa", children: ["fc"] },
                  { label: "Inadimplência", children: ["inad"] },
                ],
              },
              { id: "fc", component: "Card", children: ["fcTitle", "fcList", "fcBtn"] },
              { id: "fcTitle", component: "Text", text: "Lançamentos do período", variant: "subtitle" },
              {
                id: "fcList",
                component: "List",
                items: [
                  { title: "Comissão de fechamento (40%)", subtitle: "Pendente", trailing: "R$ 64.800,00" },
                  { title: "Repasse ao proprietário", subtitle: "Pendente", trailing: "R$ 2.538.000,00" },
                ],
              },
              {
                id: "fcBtn",
                component: "Button",
                label: "Abrir lançamentos",
                action: { name: "open_path", context: { openPath: "/financeiro/lancamentos" } },
              },
              { id: "inad", component: "Card", children: ["inadList"] },
              {
                id: "inadList",
                component: "List",
                items: [{ title: "0-30 dias", subtitle: "0 títulos", trailing: "R$ 0,00" }],
              },
            ],
          },
        },
      ]),
      "```",
    ].join("\n");

    const parsed = parseSuiteeA2UIFences(finDash, "dash");
    expect(parsed.cleaned).toBe("### Resumo");
    expect(parsed.envelopes).toHaveLength(2);

    const surfaces = buildA2UISurfacesFromEnvelopes(parsed.envelopes);
    expect(surfaces).toHaveLength(1);

    const onAction = vi.fn();
    render(
      <MemoryRouter>
        <A2UISurface surface={surfaces[0]} onUpdateData={vi.fn()} onAction={onAction} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Dashboard financeiro")).toBeInTheDocument();
    expect(screen.getByText("Recebido no período")).toBeInTheDocument();
    expect(screen.getByText("Comissão de fechamento (40%)")).toBeInTheDocument();
    expect(screen.getByText("R$ 64.800,00")).toBeInTheDocument();

    const inadTab = screen.getByRole("tab", { name: "Inadimplência" });
    fireEvent.mouseDown(inadTab);
    fireEvent.click(inadTab);
    expect(screen.getByText("0-30 dias")).toBeInTheDocument();
  });

  it("promotes flat createSurface/updateComponents envelopes in json fence and translates A2UI controls", () => {
    const rawFlat = [
      "Resumo da esteira:",
      "```json",
      JSON.stringify([
        {
          type: "createSurface",
          surfaceId: "pipeline-resumo",
          title: "Resumo da esteira",
        },
        {
          type: "updateComponents",
          surfaceId: "pipeline-resumo",
          components: [
            { type: "SuiteeMetricCard", label: "Negociações ativas", value: "1", tone: "info" },
            { type: "SuiteeMetricCard", label: "Propostas", value: "1", tone: "ok" },
            { type: "SuiteeMetricCard", label: "Valor da negociação", value: "R$ 3.200.000,00", tone: "ok" },
          ],
        },
      ]),
      "```",
    ].join("\n");

    const parsed = parseSuiteeA2UIFences(rawFlat, "flat");
    expect(parsed.cleaned).toBe("Resumo da esteira:");
    expect(parsed.envelopes).toHaveLength(2);

    const surfaces = buildA2UISurfacesFromEnvelopes(parsed.envelopes);
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0].surfaceId).toBe("pipeline-resumo");

    render(
      <MemoryRouter>
        <A2UISurface surface={surfaces[0]} onUpdateData={vi.fn()} onAction={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Resumo da esteira")).toBeInTheDocument();
    expect(screen.getByText("Negociações ativas")).toBeInTheDocument();
    expect(screen.getByText("Propostas")).toBeInTheDocument();
    expect(screen.getByText("R$ 3.200.000,00")).toBeInTheDocument();
  });

  it("translates A2UI form field labels, button labels, card titles and ChoicePicker options to pt-BR", () => {
    const raw = [
      "```a2ui",
      JSON.stringify([
        {
          type: "createSurface",
          surfaceId: "i18n-s1",
          title: "Status ACCEPTED",
        },
        {
          type: "updateComponents",
          surfaceId: "i18n-s1",
          components: [
            { id: "root", component: "Column", children: ["f1", "sel1", "btn1"] },
            { id: "f1", component: "TextField", label: "due_date", valuePath: "/dueDate" },
            { id: "sel1", component: "ChoicePicker", label: "status", valuePath: "/status", options: ["PENDING", "ACCEPTED"] },
            { id: "btn1", component: "Button", label: "Confirm", action: { name: "confirm" } },
          ],
        },
      ]),
      "```",
    ].join("\n");

    const parsed = parseSuiteeA2UIFences(raw, "i18n");
    expect(parsed.envelopes).toHaveLength(2);
    const surfaces = buildA2UISurfacesFromEnvelopes(parsed.envelopes);

    render(
      <MemoryRouter>
        <A2UISurface surface={surfaces[0]} onUpdateData={vi.fn()} onAction={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Vencimento")).toBeInTheDocument();
    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeInTheDocument();
  });

  it("recognizes input field aliases, inline defaults, object ChoicePicker options, and merges form values on Button submit without contextPath", () => {
    const raw = [
      "Preencha:",
      "```suitee_a2ui",
      JSON.stringify([
        {
          version: A2UI_PROTOCOL_VERSION,
          catalogId: SUITE_CATALOG_ID,
          surfaceId: "form-aliases",
          createSurface: { surfaceId: "form-aliases", catalogId: SUITE_CATALOG_ID, title: "Novo Lead" },
        },
        {
          version: A2UI_PROTOCOL_VERSION,
          catalogId: SUITE_CATALOG_ID,
          surfaceId: "form-aliases",
          updateComponents: {
            surfaceId: "form-aliases",
            components: [
              { id: "root", component: "Column", children: ["f_name", "f_email", "f_role", "f_save"] },
              { id: "f_name", component: "TextField", label: "Nome", bind: "form.name", defaultValue: "Ana" },
              { id: "f_email", component: "TextField", title: "E-mail", type: "email", value: { "@path": "/form/email" } },
              {
                id: "f_role",
                component: "ChoicePicker",
                label: "Perfil",
                name: "role",
                items: [{ label: "Comprador", value: "buyer" }, { label: "Inquilino", value: "tenant" }],
                defaultValue: "buyer",
              },
              {
                id: "f_save",
                component: "Button",
                label: "Salvar",
                action: {
                  name: "confirm_action",
                  context: { action_id: "act-1", tool_name: "create_lead", email: { "@path": "/form/email" } },
                },
              },
            ],
          },
        },
      ]),
      "```",
    ].join("\n");

    const parsed = parseSuiteeA2UIFences(raw, "alias");
    expect(parsed.envelopes).toHaveLength(2);
    const { result } = renderHook(() => useA2UISurfaces());
    act(() => {
      result.current.dispatchEnvelopes(parsed.envelopes);
    });
    const onAction = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <A2UISurface
          surface={result.current.surfaces["form-aliases"]}
          onUpdateData={result.current.updateDataValue}
          onAction={onAction}
        />
      </MemoryRouter>,
    );

    expect(screen.getByDisplayValue("Ana")).toBeInTheDocument();
    const emailInput = screen.getByLabelText("E-mail");
    fireEvent.change(emailInput, { target: { value: "ana@exemplo.com" } });
    rerender(
      <MemoryRouter>
        <A2UISurface
          surface={result.current.surfaces["form-aliases"]}
          onUpdateData={result.current.updateDataValue}
          onAction={onAction}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(onAction).toHaveBeenCalledWith({
      surfaceId: "form-aliases",
      componentId: "f_save",
      actionName: "confirm_action",
      context: {
        name: "Ana",
        email: "ana@exemplo.com",
        role: "buyer",
        action_id: "act-1",
        tool_name: "create_lead",
      },
    });
  });
});
