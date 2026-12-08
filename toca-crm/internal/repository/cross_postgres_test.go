package repository

import (
	"fmt"
	"strings"
	"testing"
)

func countTopLevelSelectColumns(query string) int {
	upper := strings.ToUpper(query)
	selIdx := strings.Index(upper, "SELECT ")
	fromIdx := strings.Index(upper, "\n\t\tFROM ")
	if selIdx == -1 || fromIdx == -1 || fromIdx <= selIdx {
		return 0
	}
	projection := query[selIdx+len("SELECT ") : fromIdx]
	cols := 1
	parenDepth := 0
	inSingleQuote := false
	for i := 0; i < len(projection); i++ {
		ch := projection[i]
		if ch == '\'' {
			inSingleQuote = !inSingleQuote
			continue
		}
		if inSingleQuote {
			continue
		}
		switch ch {
		case '(':
			parenDepth++
		case ')':
			if parenDepth > 0 {
				parenDepth--
			}
		case ',':
			if parenDepth == 0 {
				cols++
			}
		}
	}
	return cols
}

func TestBuildAvailablePropertiesQueryMatchesScanColumnCount(t *testing.T) {
	values := []any{
		"prop-1",
		"Cobertura Solar",
		"Jardins",
		"Sao Paulo",
		"SP",
		"https://cdn.example.com/1.jpg",
		850000.0,
		"sale",
		3,
		2,
		2,
		140.5,
		"apartment",
		[]byte(`[{"url":"https://cdn.example.com/1.jpg"},{"url":"https://cdn.example.com/2.jpg"}]`),
	}

	for _, listingType := range []string{"sale", "rent"} {
		query := buildAvailablePropertiesQuery(listingType)
		selectCols := countTopLevelSelectColumns(query)

		var scanCount int
		item, err := scanAvailableProperty(func(dest ...any) error {
			scanCount = len(dest)
			if len(dest) != len(values) {
				return fmt.Errorf("expected %d scan destinations, got %d", len(values), len(dest))
			}
			for i := range dest {
				switch ptr := dest[i].(type) {
				case *string:
					*ptr = values[i].(string)
				case *float64:
					*ptr = values[i].(float64)
				case *int:
					*ptr = values[i].(int)
				case *[]byte:
					*ptr = values[i].([]byte)
				default:
					return fmt.Errorf("unexpected scan target type %T at index %d", dest[i], i)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatalf("listingType=%s: scan failed: %v", listingType, err)
		}
		if selectCols != scanCount {
			t.Fatalf("listingType=%s: SELECT has %d columns, rows.Scan expects %d", listingType, selectCols, scanCount)
		}
		if item.ID != "prop-1" || item.Title != "Cobertura Solar" || len(item.MediaImages) != 2 {
			t.Fatalf("unexpected decoded item: %+v", item)
		}
	}
}

func TestActivePartnershipsQueryDoesNotAssumeAccountsDeletedAt(t *testing.T) {
	if strings.Contains(activePartnershipsQuery, "a.deleted_at") {
		t.Fatalf("toca_auth.accounts não possui deleted_at; query inválida: %s", activePartnershipsQuery)
	}
	if !strings.Contains(activePartnershipsQuery, "AND deleted_at IS NULL") {
		t.Fatalf("core.partnerships deve filtrar deleted_at IS NULL: %s", activePartnershipsQuery)
	}
}
