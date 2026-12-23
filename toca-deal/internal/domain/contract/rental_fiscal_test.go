package contract

import "testing"

func TestIsValidRentalFiscalCode(t *testing.T) {
	valid := []string{"", "99.03.01", "99.03.02", "99.03.03", "99.03.04", "99.03.05", " 99.03.01 "}
	for _, code := range valid {
		if !IsValidRentalFiscalCode(code) {
			t.Errorf("expected %q to be valid", code)
		}
	}

	invalid := []string{"99.03.00", "99.03.06", "99.04.01", "17.12", "invalid"}
	for _, code := range invalid {
		if IsValidRentalFiscalCode(code) {
			t.Errorf("expected %q to be invalid", code)
		}
	}
}
