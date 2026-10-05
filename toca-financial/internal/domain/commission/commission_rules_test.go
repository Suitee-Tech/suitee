package commission

import (
	"testing"
	"time"
)

func TestRule_Validate(t *testing.T) {
	tests := []struct {
		name    string
		rule    Rule
		wantErr bool
	}{
		{
			name:    "valid",
			rule:    Rule{TenantID: "t1", Role: RoleCaptador, DefaultPercentage: 30},
			wantErr: false,
		},
		{
			name:    "missing tenant",
			rule:    Rule{Role: RoleCaptador, DefaultPercentage: 30},
			wantErr: true,
		},
		{
			name:    "invalid role",
			rule:    Rule{TenantID: "t1", Role: "ghost", DefaultPercentage: 30},
			wantErr: true,
		},
		{
			name:    "negative percentage",
			rule:    Rule{TenantID: "t1", Role: RoleCaptador, DefaultPercentage: -1},
			wantErr: true,
		},
		{
			name:    "over 100",
			rule:    Rule{TenantID: "t1", Role: RoleCaptador, DefaultPercentage: 101},
			wantErr: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := tt.rule.Validate()
			if (err != nil) != tt.wantErr {
				t.Errorf("Validate() err = %v, wantErr = %v", err, tt.wantErr)
			}
		})
	}
}

func TestPercentageFor_FallsBackToDefaults(t *testing.T) {
	got := PercentageFor(nil, RoleCaptador)
	if got != DefaultPercentages[RoleCaptador] {
		t.Errorf("expected %v, got %v", DefaultPercentages[RoleCaptador], got)
	}
}

func TestPercentageFor_OverrideWinsOverDefault(t *testing.T) {
	rules := []Rule{
		{TenantID: "t1", Role: RoleCaptador, DefaultPercentage: 45},
	}
	got := PercentageFor(rules, RoleCaptador)
	if got != 45 {
		t.Errorf("expected override 45, got %v", got)
	}
}

func TestPercentageFor_UnknownRoleReturnsZero(t *testing.T) {
	got := PercentageFor(nil, Role("ghost"))
	if got != 0 {
		t.Errorf("expected 0 for unknown role, got %v", got)
	}
}

// A reabertura existe para o relançamento depois de cancelar a ordem de
// pagamento: a comissão cancelada volta a PENDING (com o carimbo do
// cancelamento limpo) e uma comissão PAGA continua exigindo estorno.
func TestReopen_OnlyCancelledCommissionComesBack(t *testing.T) {
	cancelledAt := time.Now()
	c := &Commission{ID: "c1", Status: StatusCancelled, CancelledAt: &cancelledAt}
	if err := c.Reopen("operator-1", "reaberta para relançamento"); err != nil {
		t.Fatalf("Reopen: %v", err)
	}
	if c.Status != StatusPending {
		t.Errorf("status = %s, want PENDING", c.Status)
	}
	if c.CancelledAt != nil {
		t.Errorf("cancelled_at = %v, want nil", c.CancelledAt)
	}
	if c.Note != "reaberta para relançamento" || c.RequestedBy != "operator-1" {
		t.Errorf("trilha da reabertura incompleta: note=%q requested_by=%q", c.Note, c.RequestedBy)
	}
	// idempotente
	if err := c.Reopen("operator-1", "de novo"); err != nil || c.Status != StatusPending {
		t.Errorf("Reopen repetido: err=%v status=%s", err, c.Status)
	}

	paid := &Commission{ID: "c2", Status: StatusPaid}
	if err := paid.Reopen("operator-1", ""); err == nil {
		t.Error("comissão PAGA foi reaberta: dinheiro que saiu exige estorno")
	}
	approved := &Commission{ID: "c3", Status: StatusApproved}
	if err := approved.Reopen("operator-1", ""); err == nil {
		t.Error("comissão APROVADA foi reaberta — só CANCELADA reabre")
	}
}
