import { describe, expect, it } from "vitest";
import type { Company, User } from "../services/auth.service";
import { getActiveCompany, getCompanyDisplayName } from "./tenant";

function company(id: string, name: string, legalName?: string): Company {
  return {
    id,
    name,
    legal_name: legalName,
    tax_id: "",
    email: "",
    type: "company",
    is_active: true,
  };
}

function user(currentCompanyId?: string): User {
  return {
    id: "user-1",
    email: "corretor@imobiliaria.test",
    firstname: "Ana",
    lastname: "Souza",
    role: "admin",
    current_company_id: currentCompanyId,
  };
}

describe("getActiveCompany", () => {
  const cariri = company("company-cariri", "Cariri Imóveis", "Cariri Imóveis Ltda");
  const recife = company("company-recife", "Recife Imóveis");

  it("usa a empresa do current_company_id", () => {
    expect(getActiveCompany(user("company-recife"), [cariri, recife])).toBe(recife);
  });

  it("cai para a primeira empresa quando o vínculo atual não existe mais", () => {
    expect(getActiveCompany(user("company-removida"), [cariri, recife])).toBe(cariri);
  });

  it("prefere a lista do AuthContext, que é recarregada após salvar Configurações", () => {
    const stale = { ...user("company-recife"), companies: [company("company-recife", "Nome antigo")] };
    expect(getActiveCompany(stale, [cariri, recife])).toBe(recife);
  });

  it("usa user.companies como fallback enquanto a lista não chegou", () => {
    const withCompanies = { ...user("company-cariri"), companies: [cariri] };
    expect(getActiveCompany(withCompanies, [])).toBe(cariri);
  });

  it("devolve undefined sem empresas", () => {
    expect(getActiveCompany(user("company-cariri"), [])).toBeUndefined();
    expect(getActiveCompany(null, undefined)).toBeUndefined();
  });
});

describe("getCompanyDisplayName", () => {
  it("prefere o nome fantasia", () => {
    expect(getCompanyDisplayName(company("c", "Cariri Imóveis", "Cariri Imóveis Ltda"))).toBe("Cariri Imóveis");
  });

  it("cai para a razão social quando o nome fantasia está vazio", () => {
    expect(getCompanyDisplayName(company("c", "  ", "Cariri Imóveis Ltda"))).toBe("Cariri Imóveis Ltda");
  });

  it("devolve undefined quando não há nome utilizável", () => {
    expect(getCompanyDisplayName(company("c", "", ""))).toBeUndefined();
    expect(getCompanyDisplayName(undefined)).toBeUndefined();
  });
});
