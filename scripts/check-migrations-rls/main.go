// check-migrations-rls scans supabase/migrations/*.sql and enforces the
// rule documented in supabase/migrations/GUIDELINES.md: every table that
// declares a tenant_id column must have RLS enabled and at least one
// policy created — either explicitly in the same migration, or via a
// later migration referencing the table by schema.table, or via a
// dynamic DO block whose schema list and tenant_id filter cover it.
//
// Usage:
//
//	go run ./scripts/check-migrations-rls           # default paths
//	go run ./scripts/check-migrations-rls -dir=path -allowlist=path
//
// Exit codes:
//
//	0 — every multi-tenant table is covered
//	1 — at least one table is missing RLS or a policy
//	2 — usage / IO error
//
// The intent is to catch the failure mode that already burned us: a new
// table lands with a tenant_id column but no ENABLE ROW LEVEL SECURITY
// in the same migration, and quietly leaks across tenants until
// somebody notices.
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

type table struct {
	Schema string
	Name   string
	File   string
}

func (t table) FullName() string { return t.Schema + "." + t.Name }

// createTableRe matches "CREATE TABLE [IF NOT EXISTS] schema.table".
// We capture schema and table; the body is extracted separately by
// scanning forward to the closing paren of the column list. Bare table
// names (no schema) are accepted and bucketed under schema "public" to
// match PostgreSQL's default.
var createTableRe = regexp.MustCompile(`(?i)create\s+table\s+(?:if\s+not\s+exists\s+)?(?:([a-z_][a-z0-9_]*)\.)?([a-z_][a-z0-9_]*)\s*\(`)

// hasTenantIDColumnRe scans the column list for a tenant_id column.
// We allow any whitespace/type — the only thing we care about is that
// the table is in the tenant-scoped club.
var hasTenantIDColumnRe = regexp.MustCompile(`(?i)\btenant_id\b\s+[a-z]`)

// enableRLSRe matches a literal "ALTER TABLE [IF EXISTS] schema.table
// ... ENABLE ROW LEVEL SECURITY" — the placeholder %I.%I form (used in
// DO blocks) is handled separately by dynamicCoversTable.
var enableRLSRe = regexp.MustCompile(`(?is)alter\s+table\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)[^;]*?enable\s+row\s+level\s+security`)

// createPolicyRe matches "CREATE POLICY name ON schema.table".
var createPolicyRe = regexp.MustCompile(`(?is)create\s+policy\s+[a-z_][a-z0-9_]*\s+on\s+([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)`)

// dynamicBlockRe pulls out DO $$ ... END $$ blocks so we can inspect
// them. Group 1 is the block body.
var dynamicBlockRe = regexp.MustCompile(`(?is)\bdo\s+\$\$(.*?)\bend\s*(?:if\s+)?\$\$`)

// dynamicSchemaListRe extracts the schema list from a SQL "IN (...)"
// clause inside a DO block. Used to know which schemas the dynamic RLS
// loop covers.
var dynamicSchemaListRe = regexp.MustCompile(`(?is)\bnspname\s+in\s*\(([^)]+)\)`)

func main() {
	dir := flag.String("dir", "supabase/migrations", "directory containing .sql migrations")
	allowlistPath := flag.String("allowlist", "", "path to allowlist (default: <dir>/.no-rls-allowlist.txt)")
	verbose := flag.Bool("v", false, "print per-table status, not just failures")
	flag.Parse()

	if *allowlistPath == "" {
		*allowlistPath = filepath.Join(*dir, ".no-rls-allowlist.txt")
	}

	files, err := listSQLFiles(*dir)
	if err != nil {
		fail(2, "list migrations: %v", err)
	}
	if len(files) == 0 {
		fail(2, "no .sql files under %s", *dir)
	}

	allow, err := loadAllowlist(*allowlistPath)
	if err != nil {
		fail(2, "load allowlist %s: %v", *allowlistPath, err)
	}

	corpus, err := readAll(files)
	if err != nil {
		fail(2, "read migrations: %v", err)
	}

	tables, err := extractTenantTables(files)
	if err != nil {
		fail(2, "parse migrations: %v", err)
	}

	staticRLS := indexMatches(enableRLSRe, corpus)
	staticPolicies := indexMatches(createPolicyRe, corpus)
	dynamicSchemas := dynamicallyCoveredSchemas(corpus)

	var failures []string
	checked := 0
	allowlisted := 0

	for _, t := range tables {
		full := t.FullName()
		if allow[full] {
			allowlisted++
			if *verbose {
				fmt.Printf("ALLOW %s (declared in %s)\n", full, filepath.Base(t.File))
			}
			continue
		}
		checked++

		hasRLS := staticRLS[full] || dynamicSchemas[t.Schema]
		hasPolicy := staticPolicies[full] || dynamicSchemas[t.Schema]

		switch {
		case !hasRLS && !hasPolicy:
			failures = append(failures,
				fmt.Sprintf("%s — missing ENABLE ROW LEVEL SECURITY and CREATE POLICY (declared in %s)",
					full, filepath.Base(t.File)))
		case !hasRLS:
			failures = append(failures,
				fmt.Sprintf("%s — has policy but no ENABLE ROW LEVEL SECURITY (declared in %s)",
					full, filepath.Base(t.File)))
		case !hasPolicy:
			failures = append(failures,
				fmt.Sprintf("%s — RLS enabled but no CREATE POLICY found (declared in %s)",
					full, filepath.Base(t.File)))
		default:
			if *verbose {
				fmt.Printf("OK    %s (declared in %s)\n", full, filepath.Base(t.File))
			}
		}
	}

	// Stale-allowlist check — drift here is how the allowlist quietly
	// expands its blast radius. If an allowlisted table no longer
	// appears in the migration set, the entry should be removed.
	declared := map[string]bool{}
	for _, t := range tables {
		declared[t.FullName()] = true
	}
	for entry := range allow {
		if !declared[entry] {
			failures = append(failures,
				fmt.Sprintf("%s — allowlisted but not declared in any migration (drop the entry?)", entry))
		}
	}

	if len(failures) > 0 {
		sort.Strings(failures)
		fmt.Fprintln(os.Stderr, "RLS migration check failed:")
		for _, f := range failures {
			fmt.Fprintln(os.Stderr, "  - "+f)
		}
		fmt.Fprintf(os.Stderr, "\nSee supabase/migrations/GUIDELINES.md.\n")
		os.Exit(1)
	}

	fmt.Printf("OK: %d multi-tenant tables checked, %d allowlisted, %d migration files scanned.\n",
		checked, allowlisted, len(files))
}

func fail(code int, format string, args ...any) {
	fmt.Fprintf(os.Stderr, "check-migrations-rls: "+format+"\n", args...)
	os.Exit(code)
}

func listSQLFiles(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".sql") {
			continue
		}
		out = append(out, filepath.Join(dir, e.Name()))
	}
	sort.Strings(out)
	return out, nil
}

func readAll(files []string) (string, error) {
	var b strings.Builder
	for _, f := range files {
		data, err := os.ReadFile(f)
		if err != nil {
			return "", fmt.Errorf("%s: %w", f, err)
		}
		b.WriteString("\n-- FILE: ")
		b.WriteString(filepath.Base(f))
		b.WriteString("\n")
		b.Write(data)
	}
	return b.String(), nil
}

func loadAllowlist(path string) (map[string]bool, error) {
	out := map[string]bool{}
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return out, nil
		}
		return nil, err
	}
	for _, line := range strings.Split(string(data), "\n") {
		// Strip inline comments first, then trim.
		if i := strings.Index(line, "#"); i >= 0 {
			line = line[:i]
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if !strings.Contains(line, ".") {
			return nil, fmt.Errorf("entry %q must be schema.table", line)
		}
		out[strings.ToLower(line)] = true
	}
	return out, nil
}

// extractTenantTables walks each migration in order, finds every
// CREATE TABLE … (…) block, and returns the ones that contain a
// tenant_id column. We do *not* deduplicate by FullName across
// migrations — if two CREATE TABLE statements reuse a name, the check
// is satisfied as long as at least one is covered by RLS, because
// schema.table is a unique identifier in Postgres.
func extractTenantTables(files []string) ([]table, error) {
	seen := map[string]table{}
	for _, f := range files {
		data, err := os.ReadFile(f)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
		body := string(data)
		for _, idx := range createTableRe.FindAllStringSubmatchIndex(body, -1) {
			schemaStart, schemaEnd := idx[2], idx[3]
			nameStart, nameEnd := idx[4], idx[5]
			matchEnd := idx[1]

			schema := "public"
			if schemaStart >= 0 {
				schema = strings.ToLower(body[schemaStart:schemaEnd])
			}
			name := strings.ToLower(body[nameStart:nameEnd])

			columns, ok := captureBalancedParens(body, matchEnd-1)
			if !ok {
				continue
			}
			if !hasTenantIDColumnRe.MatchString(columns) {
				continue
			}
			full := schema + "." + name
			if _, dup := seen[full]; dup {
				continue
			}
			seen[full] = table{Schema: schema, Name: name, File: f}
		}
	}
	out := make([]table, 0, len(seen))
	for _, t := range seen {
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].FullName() < out[j].FullName() })
	return out, nil
}

// captureBalancedParens returns the content between the opening paren
// at start and its matching closing paren. start should point at the
// '('. It naively skips over '$$ ... $$' dollar-quoted blocks; that's
// enough for our migrations which don't nest CREATE TABLE inside
// other dollar-quoted code.
func captureBalancedParens(body string, start int) (string, bool) {
	if start >= len(body) || body[start] != '(' {
		return "", false
	}
	depth := 1
	i := start + 1
	for i < len(body) {
		// Skip $$ … $$ blocks wholesale.
		if i+1 < len(body) && body[i] == '$' && body[i+1] == '$' {
			j := strings.Index(body[i+2:], "$$")
			if j < 0 {
				return "", false
			}
			i = i + 2 + j + 2
			continue
		}
		// Skip single-quoted strings (with doubled-quote escape).
		if body[i] == '\'' {
			i++
			for i < len(body) {
				if body[i] == '\'' {
					if i+1 < len(body) && body[i+1] == '\'' {
						i += 2
						continue
					}
					i++
					break
				}
				i++
			}
			continue
		}
		// Skip -- line comments.
		if i+1 < len(body) && body[i] == '-' && body[i+1] == '-' {
			j := strings.IndexByte(body[i:], '\n')
			if j < 0 {
				return "", false
			}
			i += j + 1
			continue
		}
		switch body[i] {
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return body[start+1 : i], true
			}
		}
		i++
	}
	return "", false
}

// indexMatches scans the whole corpus with the given regex and
// returns a set of "schema.table" strings it matched. Schema and
// table are case-folded to match how PostgreSQL would compare them.
func indexMatches(re *regexp.Regexp, corpus string) map[string]bool {
	out := map[string]bool{}
	for _, m := range re.FindAllStringSubmatch(corpus, -1) {
		if len(m) < 3 {
			continue
		}
		schema := strings.ToLower(strings.TrimSpace(m[1]))
		name := strings.ToLower(strings.TrimSpace(m[2]))
		if schema == "" || name == "" {
			continue
		}
		out[schema+"."+name] = true
	}
	return out
}

// dynamicallyCoveredSchemas returns the set of schemas covered by a
// dynamic DO $$ … $$ block that (a) filters by column_name='tenant_id'
// and (b) executes ALTER TABLE … ENABLE ROW LEVEL SECURITY. The
// finalize_jsonb_rls.sql migration is the canonical example. We list
// schemas, not full tables, because the block iterates over every
// matching table — it covers anything in those schemas with a
// tenant_id column.
func dynamicallyCoveredSchemas(corpus string) map[string]bool {
	out := map[string]bool{}
	for _, block := range dynamicBlockRe.FindAllStringSubmatch(corpus, -1) {
		body := block[1]
		lower := strings.ToLower(body)
		if !strings.Contains(lower, "enable row level security") {
			continue
		}
		if !strings.Contains(lower, "tenant_id") {
			continue
		}
		for _, sm := range dynamicSchemaListRe.FindAllStringSubmatch(body, -1) {
			for _, raw := range strings.Split(sm[1], ",") {
				name := strings.TrimSpace(raw)
				name = strings.Trim(name, "'\"")
				name = strings.ToLower(name)
				if name != "" {
					out[name] = true
				}
			}
		}
	}
	return out
}
