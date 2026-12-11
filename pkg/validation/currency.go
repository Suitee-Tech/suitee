package validation

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

var currencyTokenRe = regexp.MustCompile(`\d+(?:[.,]\d+)*`)

// ParseCurrencyBRLInt parses a Brazilian or international currency string (such
// as "R$ 4.165,00", "4165.80", or "12.500") and rounds to whole reais.
func ParseCurrencyBRLInt(raw string) (int, bool) {
	token := currencyTokenRe.FindString(strings.TrimSpace(raw))
	if token == "" {
		return 0, false
	}
	lastComma := strings.LastIndexByte(token, ',')
	lastDot := strings.LastIndexByte(token, '.')
	var canonical string
	switch {
	case lastComma >= 0 && lastDot >= 0:
		if lastComma > lastDot {
			canonical = strings.ReplaceAll(strings.ReplaceAll(token, ".", ""), ",", ".")
		} else {
			canonical = strings.ReplaceAll(token, ",", "")
		}
	case lastComma >= 0:
		after := len(token) - lastComma - 1
		if after > 0 && after <= 2 {
			canonical = strings.ReplaceAll(token[:lastComma], ",", "") + "." + token[lastComma+1:]
		} else {
			canonical = strings.ReplaceAll(token, ",", "")
		}
	case lastDot >= 0:
		after := len(token) - lastDot - 1
		if strings.Count(token, ".") == 1 && after > 0 && after <= 2 {
			canonical = token
		} else {
			canonical = strings.ReplaceAll(token, ".", "")
		}
	default:
		canonical = token
	}
	f, err := strconv.ParseFloat(canonical, 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, false
	}
	return int(math.Round(f)), true
}
