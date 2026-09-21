#!/usr/bin/env python3
"""Prova de mutação do fechamento A13 (comissão avulsa).

Cada mutação REMOVE uma guarda e o teste correspondente TEM de falhar; em
seguida o arquivo é restaurado a partir de uma cópia em /tmp (nunca de
`git checkout`: o repositório tem trabalho não commitado).
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path("/Users/macbookair/toca/toca-financial")

COMMISSION_SERVICE = ROOT / "internal/services/commission_service.go"
COMMISSION_HANDLER = ROOT / "internal/handlers/commission_handler.go"
WITHDRAWAL_HANDLER = ROOT / "internal/handlers/withdrawal_handler.go"
TRANSFER_HANDLER = ROOT / "internal/handlers/transfer_handler.go"
TRANSACTION_SERVICE = ROOT / "internal/services/transaction_service.go"

MUTATIONS = [
    {
        "id": "M1",
        "desc": "remove criador != aprovador da comissão avulsa",
        "file": COMMISSION_SERVICE,
        "old": """	if payoutOrderID == "" {
		if err := requireDistinctRequesterAndApprover(ctx, c.RequestedBy, actor); err != nil {
			return nil, err
		}
	}
""",
        "new": "",
        "tests": [
            ("./internal/services/", "TestStandaloneCommissionRequesterCannotApproveAndApproverCannotPay"),
            ("./internal/handlers/", "TestCommissionStandaloneSegregationOfDuties"),
        ],
    },
    {
        "id": "M2",
        "desc": "remove aprovador != pagador da comissão avulsa",
        "file": COMMISSION_SERVICE,
        "old": """		if err := requireDistinctApproverAndPayer(ctx, c.ApprovedBy, actor); err != nil {
			return nil, err
		}
""",
        "new": "",
        "tests": [
            ("./internal/services/", "TestStandaloneCommissionRequesterCannotApproveAndApproverCannotPay"),
            ("./internal/handlers/", "TestCommissionStandaloneSegregationOfDuties"),
        ],
    },
    {
        "id": "M3",
        "desc": "aprovação deixa de gravar ApprovedBy (sem base de comparação para o pagador)",
        "file": COMMISSION_SERVICE,
        "old": """	if payoutOrderID == "" {
		if trimmed := strings.TrimSpace(actor); trimmed != "" {
			c.ApprovedBy = trimmed
		}
	}
""",
        "new": "",
        "tests": [
            ("./internal/services/", "TestStandaloneCommissionRequesterCannotApproveAndApproverCannotPay"),
            ("./internal/handlers/", "TestCommissionStandaloneSegregationOfDuties"),
        ],
    },
    {
        "id": "M4",
        "desc": "lançamento manual deixa de registrar o solicitante do contexto autenticado",
        "file": TRANSACTION_SERVICE,
        "old": """	requestedBy, _ := pkgcontext.GetAccountID(ctx)
	return s.batchCreatePosting(ctx, tenantID, operationKey, requestedBy, items, commissions, retention)""",
        "new": """	_, _ = pkgcontext.GetAccountID(ctx)
	return s.batchCreatePosting(ctx, tenantID, operationKey, "", items, commissions, retention)""",
        "tests": [
            ("./internal/services/", "TestBatchCreatePostingRecordsRequesterFromAuthenticatedContext"),
        ],
    },
    {
        "id": "M5",
        "desc": "comissão volta a renderizar a recusa de SoD como 400",
        "file": COMMISSION_HANDLER,
        "old": """	if isSegregationOfDutiesError(err) {
		response.Conflict(c, err.Error())
		return
	}
""",
        "new": "",
        "tests": [("./internal/handlers/", "TestSegregationOfDutiesErrorsRenderAsConflict|TestCommissionStandaloneSegregationOfDuties")],
    },
    {
        "id": "M6",
        "desc": "saque volta a renderizar a recusa de SoD como 500",
        "file": WITHDRAWAL_HANDLER,
        "old": """	case isSegregationOfDutiesError(err):
		response.Conflict(c, err.Error())
""",
        "new": "",
        "tests": [("./internal/handlers/", "TestSegregationOfDutiesErrorsRenderAsConflict")],
    },
    {
        "id": "M7",
        "desc": "repasse volta a renderizar a recusa de SoD como 500",
        "file": TRANSFER_HANDLER,
        "old": """		} else if errors.Is(err, transfer.ErrConcurrentModification) ||
			isSegregationOfDutiesError(err) ||
			errors.Is(err, service.ErrTransferSettlementJournalMissing) ||""",
        "new": """		} else if errors.Is(err, transfer.ErrConcurrentModification) ||
			errors.Is(err, service.ErrTransferSettlementJournalMissing) ||""",
        "tests": [("./internal/handlers/", "TestTransferProcessSoDMapsToHTTP409")],
    },
]


def backup(path: pathlib.Path, tmp: pathlib.Path) -> pathlib.Path:
    dest = tmp / path.name
    shutil.copy2(path, dest)
    return dest


def run_tests(packages, pattern) -> tuple[int, str]:
    env = dict(os.environ, GOWORK="off")
    proc = subprocess.run(
        ["go", "test", packages, "-run", pattern, "-count=1"],
        cwd=ROOT, capture_output=True, text=True, env=env,
    )
    return proc.returncode, (proc.stdout + proc.stderr)


def main() -> int:
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="a13-mutations-"))
    failures = []
    for mutation in MUTATIONS:
        path = mutation["file"]
        original = path.read_text()
        backup(path, tmp)
        if mutation["old"] not in original:
            print(f"{mutation['id']}: PADRAO NAO ENCONTRADO em {path.name}")
            return 2
        path.write_text(original.replace(mutation["old"], mutation["new"], 1))
        try:
            print(f"== {mutation['id']} — {mutation['desc']}")
            for package, pattern in mutation["tests"]:
                code, output = run_tests(package, pattern)
                status = "FALHOU (esperado)" if code != 0 else "PASSOU (MUTACAO NAO DETECTADA)"
                print(f"   {package} -run {pattern}: {status}")
                tail = [line for line in output.splitlines() if line.startswith("--- FAIL") or line.startswith("FAIL") or line.startswith("ok ")]
                for line in tail[:6]:
                    print(f"      {line}")
                if code == 0:
                    failures.append((mutation["id"], package, pattern))
        except Exception:
            path.write_text(original)
            raise
        path.write_text(original)
        restored = path.read_text()
        if restored != original:
            print(f"{mutation['id']}: RESTAURACAO FALHOU em {path}")
            return 3
    print()
    if failures:
        print("MUTACOES NAO DETECTADAS:")
        for item in failures:
            print("  ", item)
        return 1
    print(f"Todas as {len(MUTATIONS)} mutações foram detectadas; arquivos restaurados de {tmp}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
