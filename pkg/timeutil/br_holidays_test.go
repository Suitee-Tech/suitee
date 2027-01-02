package timeutil

import (
	"testing"
	"time"
)

func TestBrazilianBusinessDaysAndHolidays(t *testing.T) {
	loc, err := time.LoadLocation(DefaultTimezone)
	if err != nil {
		t.Fatalf("LoadLocation: %v", err)
	}

	// Fixed holidays (including Consciência Negra — Lei 14.759/2023)
	for _, d := range []string{"2026-01-01", "2026-04-21", "2026-11-20", "2026-12-25"} {
		parsed, _ := time.ParseInLocation("2006-01-02", d, loc)
		if IsBrazilianBusinessDay(parsed) {
			t.Fatalf("expected %s to be non-business day", d)
		}
	}

	// 2027 Easter is March 28 -> Good Friday is March 26, Carnaval Tue is Feb 9.
	for _, d := range []string{"2027-02-08", "2027-02-09", "2027-03-26", "2027-05-27"} {
		parsed, _ := time.ParseInLocation("2006-01-02", d, loc)
		if IsBrazilianBusinessDay(parsed) {
			t.Fatalf("expected movable holiday %s to be non-business day", d)
		}
	}

	// Municipal extra holiday support (ex.: São Paulo 2026-01-25 or 2027-01-25 Monday)
	spHoliday, _ := time.ParseInLocation("2006-01-02", "2027-01-25", loc)
	if IsBrazilianBusinessDay(spHoliday, "2027-01-25") {
		t.Fatalf("expected local holiday to be non-business day")
	}

	// Year-end civil date in BRT (2026-12-31 23:59:30 BRT == 2027-01-01 02:59:30 UTC)
	lateBRT := time.Date(2027, 1, 1, 2, 59, 30, 0, time.UTC)
	if got := DateOnly(lateBRT); got != "2026-12-31" {
		t.Fatalf("DateOnly(lateBRT) = %q, want 2026-12-31", got)
	}

	// Adding 1 business day to Wed Dec 30 2026 skips Jan 1 (New Year) -> Mon Jan 4 2027 (Dec 31 is Thu, business day; +2 hits Jan 4).
	dec30, _ := time.ParseInLocation("2006-01-02", "2026-12-30", loc)
	if got := DateOnly(AddBrazilianBusinessDays(dec30, 2)); got != "2027-01-04" {
		t.Fatalf("AddBrazilianBusinessDays(2026-12-30, 2) = %q, want 2027-01-04", got)
	}
}
