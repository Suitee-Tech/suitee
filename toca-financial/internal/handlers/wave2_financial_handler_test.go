package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/timeutil"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

func TestImportBankStatement_OversizedPayloadReturns413(t *testing.T) {
	r := newBankStatementRouter(true)
	// Real multipart upload exceeding 5 MiB limit (5<<20 bytes).
	req := buildMultipartOFX(t, "file", "huge.ofx", strings.Repeat("A", (5<<20)+4096), nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want 413 Request Entity Too Large (body=%s)", w.Code, strings.TrimSpace(w.Body.String()))
	}
}

func TestInternalChargesComAtraso_UsesTenantTimezone(t *testing.T) {
	timeutil.ResetTenantCache()
	t.Cleanup(func() {
		timeutil.SetTenantResolver(nil)
		timeutil.ResetTenantCache()
	})

	eastLoc := time.FixedZone("TEST-E14", 14*3600)
	westLoc := time.FixedZone("TEST-W12", -12*3600)
	timeutil.SetTenantResolver(func(_ context.Context, tenantID string) (*time.Location, bool) {
		switch tenantID {
		case "tenant-east":
			return eastLoc, true
		case "tenant-west":
			return westLoc, true
		default:
			return nil, false
		}
	})

	// Pick yesterday in E14 (always >= today in W12 because E14 - W12 == 26h).
	nowEast := time.Now().In(eastLoc)
	dueInEastYesterday := time.Date(nowEast.Year(), nowEast.Month(), nowEast.Day(), 12, 0, 0, 0, time.UTC).AddDate(0, 0, -1)

	c := &charge.Charge{
		ID:      "chg-tz",
		Status:  charge.StatusPending,
		DueDate: dueInEastYesterday,
	}

	gotEast := internalChargesComAtraso(context.Background(), "tenant-east", []*charge.Charge{c}, nil)
	gotWest := internalChargesComAtraso(context.Background(), "tenant-west", []*charge.Charge{c}, nil)
	if len(gotEast) != 1 || len(gotWest) != 1 {
		t.Fatalf("unexpected slice lengths east=%d west=%d", len(gotEast), len(gotWest))
	}
	if gotEast[0].DaysOverdue < 1 {
		t.Fatalf("tenant-east DaysOverdue = %d, want >= 1", gotEast[0].DaysOverdue)
	}
	if gotWest[0].DaysOverdue != 0 {
		t.Fatalf("tenant-west DaysOverdue = %d, want 0", gotWest[0].DaysOverdue)
	}
}
