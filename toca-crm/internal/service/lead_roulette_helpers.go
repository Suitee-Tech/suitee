package service

import (
	"encoding/json"
	"strings"
)

func hasIntersection(a []string, b []string) bool {
	return countIntersect(a, b) > 0
}

func countIntersect(a []string, b []string) int {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}

	set := map[string]bool{}
	for _, v := range a {
		v = strings.TrimSpace(strings.ToUpper(v))
		if v != "" {
			set[v] = true
		}
	}
	if len(set) == 0 {
		return 0
	}

	cnt := 0
	seen := map[string]bool{}
	for _, v := range b {
		v = strings.TrimSpace(strings.ToUpper(v))
		if v == "" {
			continue
		}
		if seen[v] {
			continue
		}
		seen[v] = true
		if set[v] {
			cnt++
		}
	}
	return cnt
}

func regionMatches(regions []string, preferredLocation string) bool {
	if len(regions) == 0 {
		return false
	}
	preferredLocation = strings.TrimSpace(preferredLocation)
	if preferredLocation == "" {
		return false
	}

	locationTokens := strings.FieldsFunc(preferredLocation, func(r rune) bool {
		switch r {
		case ',', '-', '/':
			return true
		default:
			return false
		}
	})
	locationSet := map[string]bool{}
	for _, t := range locationTokens {
		t = strings.TrimSpace(strings.ToUpper(t))
		if t != "" {
			locationSet[t] = true
		}
	}
	if len(locationSet) == 0 {
		return false
	}

	for _, r := range regions {
		r = strings.TrimSpace(strings.ToUpper(r))
		if r == "" {
			continue
		}
		if locationSet[r] {
			return true
		}
	}
	return false
}

func mustJSON(v interface{}) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}
