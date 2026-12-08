package main

import "testing"

func TestRouteGuardsUnitRules(t *testing.T) {
	edgeViolations := checkEdgeInternalPaths("gateway/router.go", []string{
		`v1.GET("/core/internal/secret", handler)`,
		`v1.GET("/properties", handler)`,
	})
	if len(edgeViolations) != 1 || edgeViolations[0].Rule != "C10" {
		t.Fatalf("expected C10 violation on edge /internal route, got %+v", edgeViolations)
	}

	clienteViolations := checkClienteBoundaries("toca-deal", "routes.go", []string{
		`deals := v1.Group("/deals")`,
		`deals.GET("", h.List)`,
	})
	if len(clienteViolations) == 0 || clienteViolations[0].Rule != "A11" {
		t.Fatalf("expected A11 violation when /deals group omits RejectFunctionalRole(\"cliente\"), got %+v", clienteViolations)
	}

	guardedOK := checkClienteBoundaries("toca-deal", "routes.go", []string{
		`deals := v1.Group("/deals")`,
		`deals.Use(auth.RejectFunctionalRole("cliente"))`,
		`deals.GET("", h.List)`,
	})
	if len(guardedOK) != 0 {
		t.Fatalf("expected guarded /deals group to pass, got %+v", guardedOK)
	}

	if got := checkInternalKeyGuard("routes.go", []string{`if c.GetHeader("X-Internal-Key") == k {}`}); len(got) != 1 || got[0].Rule != "M8" {
		t.Fatalf("expected M8 violation for manual header check, got %+v", got)
	}
	if got := checkSwaggerGate("routes.go", []string{`r.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))`}); len(got) != 1 || got[0].Rule != "M16" {
		t.Fatalf("expected M16 violation for raw swagger mount, got %+v", got)
	}
	if got := checkNoRawStaticMount("routes.go", []string{`r.Static("/uploads", "./uploads")`}); len(got) != 1 || got[0].Rule != "B8" {
		t.Fatalf("expected B8 violation for raw r.Static mount, got %+v", got)
	}
}
