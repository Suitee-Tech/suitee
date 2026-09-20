#!/usr/bin/env python3
"""Prova de mutação do incidente "Financeiro no portal do cliente" (403).

Cada mutação reintroduz um pedaço do defeito original e o teste correspondente
TEM de falhar; o arquivo é restaurado de uma cópia em /tmp (nunca `git checkout`
— há trabalho não commitado no repositório).
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path("/Users/macbookair/toca")
FINANCIAL_CLIENT = ROOT / "pkg/clients/financial_client.go"
DEAL_SERVICE = ROOT / "toca-deal/internal/services/deal_portal_service.go"
DEAL_HANDLER = ROOT / "toca-deal/internal/api/v1/handlers/portal_error.go"

MUTATIONS = [
    {
        "id": "M1",
        "desc": "cliente interno volta a chamar o financeiro sem tenant_id",
        "file": FINANCIAL_CLIENT,
        "old": """	query := url.Values{"tenant_id": {tenantID}}
	if accountID != "" {
		query.Set("account_id", accountID)
	}""",
        "new": """	query := url.Values{}
	if accountID != "" {
		query.Set("account_id", accountID)
	}""",
        "tests": [
            ("pkg", "./clients/", "TestFinancialListChargesByCustomerCarriesTenant"),
        ],
    },
    {
        "id": "M2",
        "desc": "toca-deal volta a chamar o financeiro sem o tenant do negócio",
        "file": DEAL_SERVICE,
        "old": "charges, err := s.financialClient.ListChargesByCustomer(ctx, foundDeal.TenantID, foundDeal.ID, accountID, role)",
        "new": "charges, err := s.financialClient.ListChargesByCustomer(ctx, \"\", foundDeal.ID, accountID, role)",
        "tests": [
            ("toca-deal", "./internal/services/", "TestPortalDealCharges"),
            ("toca-deal", "./internal/api/v1/handlers/", "TestPortalChargesHTTPStatusMapping"),
        ],
    },
    {
        "id": "M3",
        "desc": "handler volta a traduzir qualquer erro em 403 com o texto interno",
        "file": DEAL_HANDLER,
        "old": """	switch {
	case errors.Is(err, services.ErrPortalAccessDenied),
		errors.Is(err, services.ErrPortalTicketAccessDenied):
		response.Forbidden(c, err.Error())
	case errors.Is(err, services.ErrPortalUpstreamUnavailable):
		response.Error(c, http.StatusServiceUnavailable, "upstream service unavailable")
	default:
		response.InternalError(c, err)
	}""",
        "new": """	_ = errors.Is(err, services.ErrPortalTicketAccessDenied)
	_ = http.StatusServiceUnavailable
	response.Forbidden(c, err.Error())""",
        "tests": [
            ("toca-deal", "./internal/api/v1/handlers/", "TestPortalChargesHTTPStatusMapping"),
        ],
    },
]


def run_tests(module, package, pattern):
    env = dict(os.environ, GOWORK="off")
    proc = subprocess.run(
        ["go", "test", package, "-run", pattern, "-count=1"],
        cwd=ROOT / module, capture_output=True, text=True, env=env,
    )
    return proc.returncode, proc.stdout + proc.stderr


def main():
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="a3-charges-mutations-"))
    undetected = []
    for mutation in MUTATIONS:
        path = mutation["file"]
        original = path.read_text()
        shutil.copy2(path, tmp / f"{mutation['id']}-{path.name}")
        if mutation["old"] not in original:
            print(f"{mutation['id']}: PADRÃO NÃO ENCONTRADO em {path}")
            return 2
        path.write_text(original.replace(mutation["old"], mutation["new"], 1))
        try:
            print(f"== {mutation['id']} — {mutation['desc']}")
            for module, package, pattern in mutation["tests"]:
                code, output = run_tests(module, package, pattern)
                status = "FALHOU (esperado)" if code != 0 else "PASSOU (MUTAÇÃO NÃO DETECTADA)"
                print(f"   {module} {package} -run {pattern}: {status}")
                for line in output.splitlines():
                    if line.startswith("--- FAIL") or line.startswith("FAIL") or line.startswith("ok "):
                        print(f"      {line}")
                if code == 0:
                    undetected.append((mutation["id"], module, package, pattern))
        finally:
            path.write_text(original)
        if path.read_text() != original:
            print(f"{mutation['id']}: RESTAURAÇÃO FALHOU em {path}")
            return 3
    print()
    if undetected:
        print("MUTAÇÕES NÃO DETECTADAS:")
        for item in undetected:
            print("  ", item)
        return 1
    print(f"Todas as {len(MUTATIONS)} mutações foram detectadas; arquivos restaurados de {tmp}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
