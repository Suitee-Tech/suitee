package timeutil

import "time"

// IsBrazilianNationalHoliday reports whether the civil date of t (in its
// configured local timezone) is a Brazilian national bank holiday (FEBRABAN
// baseline: fixed statutory holidays including Law 14.759/2023 Consciência
// Negra plus movable Easter-derived bank holidays).
//
// Note: state and municipal holidays may also postpone boleto settlement per
// FEBRABAN rules; callers with UF/IBGE context should check extraHolidays too.
func holidayLocal(t time.Time) time.Time {
	if t.Location() == nil {
		return InLocation(t)
	}
	return t
}

func holidayStartOfDay(t time.Time) time.Time {
	local := holidayLocal(t)
	y, m, d := local.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, local.Location())
}

func IsBrazilianNationalHoliday(t time.Time, extraHolidays ...string) bool {
	local := holidayLocal(t)
	y, m, d := local.Date()
	mmdd := int(m)*100 + d

	switch mmdd {
	case 101, // Confraternização Universal
		421,  // Tiradentes
		501,  // Dia do Trabalho
		907,  // Independência do Brasil
		1012, // Nossa Senhora Aparecida
		1102, // Finados
		1115, // Proclamação da República
		1120, // Dia Nacional de Zumbi e da Consciência Negra (Lei 14.759/2023)
		1225: // Natal
		return true
	}

	easter := gregorianEaster(y, local.Location())
	for _, offset := range []int{-48, -47, -2, 60} {
		// -48 Segunda de Carnaval, -47 Terça de Carnaval, -2 Sexta-Feira Santa, +60 Corpus Christi
		h := easter.AddDate(0, 0, offset)
		if h.Month() == m && h.Day() == d {
			return true
		}
	}

	if len(extraHolidays) > 0 {
		dateKey := local.Format("2006-01-02")
		for _, extra := range extraHolidays {
			if extra == dateKey {
				return true
			}
		}
	}
	return false
}

// IsBrazilianBusinessDay reports whether t falls on a weekday that is not a
// Brazilian national bank holiday (or caller-supplied local holiday).
func IsBrazilianBusinessDay(t time.Time, extraHolidays ...string) bool {
	local := holidayLocal(t)
	wd := local.Weekday()
	if wd == time.Saturday || wd == time.Sunday {
		return false
	}
	return !IsBrazilianNationalHoliday(local, extraHolidays...)
}

// NextBrazilianBusinessDay returns the civil start-of-day of t if it is
// already a Brazilian business day, or the next valid business day otherwise.
func NextBrazilianBusinessDay(t time.Time, extraHolidays ...string) time.Time {
	cur := holidayStartOfDay(t)
	for !IsBrazilianBusinessDay(cur, extraHolidays...) {
		cur = cur.AddDate(0, 0, 1)
	}
	return cur
}

// AddBrazilianBusinessDays adds n Brazilian business days (n >= 0) to the
// civil date of t.
func AddBrazilianBusinessDays(t time.Time, n int, extraHolidays ...string) time.Time {
	cur := holidayStartOfDay(t)
	if n <= 0 {
		return cur
	}
	added := 0
	for added < n {
		cur = cur.AddDate(0, 0, 1)
		if IsBrazilianBusinessDay(cur, extraHolidays...) {
			added++
		}
	}
	return cur
}

// gregorianEaster computes Western (Gregorian) Easter Sunday using the
// Meeus/Jones/Butcher algorithm.
func gregorianEaster(year int, loc *time.Location) time.Time {
	a := year % 19
	b := year / 100
	c := year % 100
	d := b / 4
	e := b % 4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i := c / 4
	k := c % 4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	month := (h + l - 7*m + 114) / 31
	day := ((h + l - 7*m + 114) % 31) + 1
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, loc)
}
