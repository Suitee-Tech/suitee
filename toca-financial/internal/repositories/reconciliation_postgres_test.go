package repositories

import (
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

func TestFinalizeReconciliationSummaryCountsSeverity(t *testing.T) {
	t.Parallel()
	rep := &report.ReconciliationReport{
		Findings: []report.ReconciliationFinding{
			{Severity: "ERROR", Category: "duplicate"},
			{Severity: "WARN", Category: "orphan"},
			{Severity: "ERROR", Category: "consistency"},
		},
	}

	finalizeReconciliationSummary(rep)

	if rep.Summary.TotalFindings != 3 {
		t.Fatalf("total findings: got %d, want 3", rep.Summary.TotalFindings)
	}
	if rep.Summary.Errors != 2 {
		t.Fatalf("errors: got %d, want 2", rep.Summary.Errors)
	}
	if rep.Summary.Warnings != 1 {
		t.Fatalf("warnings: got %d, want 1", rep.Summary.Warnings)
	}
}
