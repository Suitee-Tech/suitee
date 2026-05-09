package commission

import "testing"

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
