package repository

import (
	"context"
	"testing"

	pkgcontext "github.com/oginoino/toca/pkg/context"
)

func TestWave4IsPortalInAppScope(t *testing.T) {
	if isPortalInAppScope(context.Background(), "tenant-1", "") {
		t.Fatal("empty account must not enable portal scope")
	}

	opCtx := pkgcontext.WithFunctionalRole(context.Background(), "corretor")
	if isPortalInAppScope(opCtx, "tenant-a", "acc-op") {
		t.Fatal("operator must stay strictly tenant-scoped")
	}

	clientCtx := pkgcontext.WithFunctionalRole(context.Background(), "cliente")
	if !isPortalInAppScope(clientCtx, "tenant-a", "acc-client") {
		t.Fatal("cliente role must enable portal user_id scope")
	}

	selfTenantCtx := pkgcontext.WithFunctionalRole(context.Background(), "")
	if !isPortalInAppScope(selfTenantCtx, "acc-otp", "acc-otp") {
		t.Fatal("OTP self-tenant (tenant == accountID) must enable portal user_id scope")
	}
}
