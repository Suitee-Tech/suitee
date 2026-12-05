package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

var (
	createPolicyBodyRe   = regexp.MustCompile(`(?is)\bcreate\s+policy\s+("?[a-z_][a-z0-9_]*"?)\s+on\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)([^;]*);`)
	dropPolicyRe         = regexp.MustCompile(`(?is)\bdrop\s+policy\s+(?:if\s+exists\s+)?("?[a-z_][a-z0-9_]*"?)\s+on\s+(?:only\s+)?([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)`)
	legacyCompanyClaimRe = regexp.MustCompile(`(?is)->{1,2}\s*'company_id'`)
)

type policyKey struct {
	table string
	name  string
}

type activePolicyState struct {
	file   string
	reason string
}

// checkLegacyJWTClaims scans migrations chronologically and fails if any active
// RLS policy (not later dropped or replaced) reads current_setting('request.jwt.claims', ...)
// or the legacy 'company_id' JWT claim instead of (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id'.
func checkLegacyJWTClaims(files []string) ([]string, error) {
	active := map[policyKey]activePolicyState{}

	type event struct {
		offset int
		kind   string // "create_policy", "drop_policy", "drop_table"
		table  string
		name   string
		reason string
	}

	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", file, err)
		}
		sql := stripSQLCommentsOnly(string(raw))

		var events []event
		for _, loc := range createPolicyBodyRe.FindAllStringSubmatchIndex(sql, -1) {
			name := normalizeIdent(sql[loc[2]:loc[3]])
			tbl := normalizeIdent(sql[loc[4]:loc[5]])
			body := sql[loc[6]:loc[7]]
			var reasons []string
			if strings.Contains(strings.ToLower(body), "request.jwt.claims") {
				reasons = append(reasons, "uses legacy request.jwt.claims instead of (SELECT auth.jwt())")
			}
			if legacyCompanyClaimRe.MatchString(body) {
				reasons = append(reasons, "uses legacy 'company_id' JWT claim instead of app_metadata ->> 'tenant_id'")
			}
			events = append(events, event{
				offset: loc[0],
				kind:   "create_policy",
				table:  tbl,
				name:   name,
				reason: strings.Join(reasons, "; "),
			})
		}
		for _, loc := range dropPolicyRe.FindAllStringSubmatchIndex(sql, -1) {
			events = append(events, event{
				offset: loc[0],
				kind:   "drop_policy",
				table:  normalizeIdent(sql[loc[4]:loc[5]]),
				name:   normalizeIdent(sql[loc[2]:loc[3]]),
			})
		}
		for _, loc := range dropTableRe.FindAllStringSubmatchIndex(sql, -1) {
			schema := "public"
			if loc[2] >= 0 && loc[3] >= 0 {
				schema = sql[loc[2]:loc[3]]
			}
			tblName := sql[loc[4]:loc[5]]
			events = append(events, event{
				offset: loc[0],
				kind:   "drop_table",
				table:  normalizeIdent(schema + "." + tblName),
			})
		}

		sort.SliceStable(events, func(i, j int) bool {
			return events[i].offset < events[j].offset
		})

		base := filepath.Base(file)
		for _, ev := range events {
			switch ev.kind {
			case "drop_policy":
				delete(active, policyKey{table: ev.table, name: ev.name})
			case "drop_table":
				for k := range active {
					if k.table == ev.table {
						delete(active, k)
					}
				}
			case "create_policy":
				key := policyKey{table: ev.table, name: ev.name}
				if ev.reason != "" {
					active[key] = activePolicyState{file: base, reason: ev.reason}
				} else {
					delete(active, key)
				}
			}
		}
	}

	var failures []string
	for k, state := range active {
		failures = append(failures, fmt.Sprintf(
			"%s policy %s (%s) — %s",
			k.table, k.name, state.file, state.reason,
		))
	}
	sort.Strings(failures)
	return failures, nil
}

func normalizeIdent(s string) string {
	return strings.ToLower(strings.Trim(strings.TrimSpace(s), `"`))
}

// stripSQLCommentsOnly removes -- line comments and /* ... */ block comments
// while preserving single-quoted and dollar-quoted string contents so JWT claim
// literals remain inspectable.
func stripSQLCommentsOnly(body string) string {
	var b strings.Builder
	b.Grow(len(body))
	n := len(body)
	for i := 0; i < n; {
		if body[i] == '-' && i+1 < n && body[i+1] == '-' {
			for i < n && body[i] != '\n' {
				b.WriteByte(' ')
				i++
			}
			continue
		}
		if body[i] == '/' && i+1 < n && body[i+1] == '*' {
			depth := 1
			b.WriteString("  ")
			i += 2
			for i < n && depth > 0 {
				if body[i] == '/' && i+1 < n && body[i+1] == '*' {
					depth++
					b.WriteString("  ")
					i += 2
				} else if body[i] == '*' && i+1 < n && body[i+1] == '/' {
					depth--
					b.WriteString("  ")
					i += 2
				} else {
					if body[i] == '\n' {
						b.WriteByte('\n')
					} else {
						b.WriteByte(' ')
					}
					i++
				}
			}
			continue
		}
		if (body[i] == 'e' || body[i] == 'E') && i+1 < n && body[i+1] == '\'' {
			b.WriteByte(body[i])
			b.WriteByte(body[i+1])
			i += 2
			for i < n {
				ch := body[i]
				b.WriteByte(ch)
				i++
				if ch == '\\' && i < n {
					b.WriteByte(body[i])
					i++
					continue
				}
				if ch == '\'' {
					if i < n && body[i] == '\'' {
						b.WriteByte(body[i])
						i++
						continue
					}
					break
				}
			}
			continue
		}
		if body[i] == '\'' {
			b.WriteByte(body[i])
			i++
			for i < n {
				ch := body[i]
				b.WriteByte(ch)
				i++
				if ch == '\'' {
					if i < n && body[i] == '\'' {
						b.WriteByte(body[i])
						i++
						continue
					}
					break
				}
			}
			continue
		}
		if body[i] == '$' {
			if tagLen := parseDollarTagLength(body[i:]); tagLen > 0 {
				tag := body[i : i+tagLen]
				b.WriteString(tag)
				i += tagLen
				if endIdx := strings.Index(body[i:], tag); endIdx >= 0 {
					b.WriteString(body[i : i+endIdx+len(tag)])
					i += endIdx + len(tag)
				} else {
					b.WriteString(body[i:])
					i = n
				}
				continue
			}
		}
		b.WriteByte(body[i])
		i++
	}
	return b.String()
}

func parseDollarTagLength(s string) int {
	if len(s) < 2 || s[0] != '$' {
		return 0
	}
	if s[1] == '$' {
		return 2
	}
	if !((s[1] >= 'a' && s[1] <= 'z') || (s[1] >= 'A' && s[1] <= 'Z') || s[1] == '_') {
		return 0
	}
	for i := 2; i < len(s); i++ {
		if s[i] == '$' {
			return i + 1
		}
		c := s[i]
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_') {
			return 0
		}
	}
	return 0
}
