package database

import "testing"

func TestResolveServicePoolLimits(t *testing.T) {
	// Fallback espelha o pool de aplicacao quando nao configurado.
	if maxC, minC := resolveServicePoolLimits(3, 0, 0); maxC != 3 || minC != 0 {
		t.Fatalf("fallback = (%d, %d), want (3, 0)", maxC, minC)
	}
	// Cap explicito reduz apenas o service pool sem alterar min<=max.
	if maxC, minC := resolveServicePoolLimits(3, 2, 1); maxC != 1 || minC != 1 {
		t.Fatalf("override clamp = (%d, %d), want (1, 1)", maxC, minC)
	}
	if maxC, minC := resolveServicePoolLimits(3, 0, 2); maxC != 2 || minC != 0 {
		t.Fatalf("override = (%d, %d), want (2, 0)", maxC, minC)
	}
	// Protege contra valores desproporcionais.
	if maxC, minC := resolveServicePoolLimits(3, 0, 100); maxC != 25 || minC != 0 {
		t.Fatalf("upper bound = (%d, %d), want (25, 0)", maxC, minC)
	}
}
