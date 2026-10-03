import { describe, expect, it } from "vitest";
import { getHelpTopic, helpTopics, searchHelp } from "./helpContent";

describe("helpContent", () => {
  it("carrega todos os tópicos do manifest com corpo não vazio", () => {
    expect(helpTopics.length).toBeGreaterThanOrEqual(20);
    for (const t of helpTopics) {
      expect(t.id).toBeTruthy();
      expect(t.title).toBeTruthy();
      expect(t.summary).toBeTruthy();
      expect(t.body.trim().length).toBeGreaterThan(200);
    }
  });

  it("busca ranqueia o tópico certo para termos do domínio", () => {
    const hits = searchHelp("gerar DIMOB", 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].topic.id).toBe("fiscal");

    const hitsLeads = searchHelp("cadastrar lead", 5);
    expect(hitsLeads.length).toBeGreaterThan(0);
    expect(hitsLeads[0].topic.id).toBe("leads");
  });

  it("resolve tópico por id e mantém links entre tópicos", () => {
    const topic = getHelpTopic("leads");
    expect(topic).toBeDefined();
    expect(topic?.body).toContain("./04-roleta.md");
  });

  it("busca sem correspondência retorna vazio", () => {
    expect(searchHelp("zzzqqq www", 5)).toHaveLength(0);
  });
});
