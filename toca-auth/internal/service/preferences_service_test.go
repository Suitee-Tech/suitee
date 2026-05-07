package service

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/oginoino/toca-auth/internal/domain/preferences"
)

type fakePrefsRepo struct {
	mu   sync.Mutex
	data map[string]*preferences.UserPreferences
}

func newFakePrefsRepo() *fakePrefsRepo {
	return &fakePrefsRepo{data: map[string]*preferences.UserPreferences{}}
}

func (r *fakePrefsRepo) GetByAccountID(_ context.Context, accountID string) (*preferences.UserPreferences, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	prefs, ok := r.data[accountID]
	if !ok {
		return nil, nil
	}
	// deep copy to mimic persistence boundary
	raw, _ := json.Marshal(prefs)
	clone := &preferences.UserPreferences{}
	_ = json.Unmarshal(raw, clone)
	return clone, nil
}

func (r *fakePrefsRepo) Upsert(_ context.Context, prefs *preferences.UserPreferences) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	raw, _ := json.Marshal(prefs)
	clone := &preferences.UserPreferences{}
	_ = json.Unmarshal(raw, clone)
	r.data[prefs.AccountID] = clone
	return nil
}

func TestPatchPreferences_PreservesUntouchedFields(t *testing.T) {
	repo := newFakePrefsRepo()
	svc := NewPreferencesService(repo)
	ctx := context.Background()
	const accountID = "acc-1"

	// seed: focus_mode=true and language already set
	if err := svc.UpdatePreferences(ctx, accountID, &preferences.UserPreferences{
		AccountID: accountID,
		Language:  "pt-BR",
		FocusMode: true,
	}); err != nil {
		t.Fatalf("seed failed: %v", err)
	}

	// patch only view_preferences for "leads"
	patch := mustRawJSON(t, map[string]any{
		"view_preferences": map[string]any{
			"leads": map[string]any{"viewMode": "list"},
		},
	})
	if err := svc.PatchPreferences(ctx, accountID, patch); err != nil {
		t.Fatalf("patch failed: %v", err)
	}

	got, err := svc.GetPreferences(ctx, accountID)
	if err != nil {
		t.Fatalf("get failed: %v", err)
	}
	if !got.FocusMode {
		t.Error("expected focus_mode to remain true after partial patch")
	}
	if got.Language != "pt-BR" {
		t.Errorf("expected language pt-BR preserved, got %q", got.Language)
	}
	if got.ViewPreferences["leads"]["viewMode"] != "list" {
		t.Errorf("expected leads.viewMode=list, got %+v", got.ViewPreferences)
	}
}

func TestPatchPreferences_MergesViewPreferencesByScope(t *testing.T) {
	repo := newFakePrefsRepo()
	svc := NewPreferencesService(repo)
	ctx := context.Background()
	const accountID = "acc-2"

	// seed two scopes with the same arbitrary shape the UI sends
	patch1 := mustRawJSON(t, map[string]any{
		"view_preferences": map[string]any{
			"leads":   map[string]any{"viewMode": "list", "statusFilter": "Todos"},
			"esteira": map[string]any{"viewMode": "kanban", "sortBy": "recent"},
		},
	})
	if err := svc.PatchPreferences(ctx, accountID, patch1); err != nil {
		t.Fatalf("seed patch failed: %v", err)
	}

	// patch only "leads" — must not wipe "esteira"
	patch2 := mustRawJSON(t, map[string]any{
		"view_preferences": map[string]any{
			"leads": map[string]any{"viewMode": "board"},
		},
	})
	if err := svc.PatchPreferences(ctx, accountID, patch2); err != nil {
		t.Fatalf("second patch failed: %v", err)
	}

	got, err := svc.GetPreferences(ctx, accountID)
	if err != nil {
		t.Fatalf("get failed: %v", err)
	}
	if got.ViewPreferences["leads"]["viewMode"] != "board" {
		t.Errorf("expected leads.viewMode=board, got %v", got.ViewPreferences["leads"]["viewMode"])
	}
	if got.ViewPreferences["esteira"]["viewMode"] != "kanban" {
		t.Errorf("expected esteira.viewMode preserved, got %+v", got.ViewPreferences["esteira"])
	}
	if got.ViewPreferences["esteira"]["sortBy"] != "recent" {
		t.Errorf("expected esteira.sortBy preserved, got %v", got.ViewPreferences["esteira"]["sortBy"])
	}
}

func TestPatchPreferences_TogglesBoolFalse(t *testing.T) {
	repo := newFakePrefsRepo()
	svc := NewPreferencesService(repo)
	ctx := context.Background()
	const accountID = "acc-3"

	if err := svc.UpdatePreferences(ctx, accountID, &preferences.UserPreferences{
		AccountID: accountID,
		FocusMode: true,
	}); err != nil {
		t.Fatalf("seed failed: %v", err)
	}

	patch := mustRawJSON(t, map[string]any{"focus_mode": false})
	if err := svc.PatchPreferences(ctx, accountID, patch); err != nil {
		t.Fatalf("patch failed: %v", err)
	}

	got, _ := svc.GetPreferences(ctx, accountID)
	if got.FocusMode {
		t.Error("expected focus_mode=false after patch with explicit false")
	}
}

func TestPatchPreferences_LastCompanyID(t *testing.T) {
	repo := newFakePrefsRepo()
	svc := NewPreferencesService(repo)
	ctx := context.Background()
	const accountID = "acc-4"

	patch := mustRawJSON(t, map[string]any{"last_company_id": "company-xyz"})
	if err := svc.PatchPreferences(ctx, accountID, patch); err != nil {
		t.Fatalf("patch failed: %v", err)
	}
	got, _ := svc.GetPreferences(ctx, accountID)
	if got.LastCompanyID != "company-xyz" {
		t.Errorf("expected last_company_id=company-xyz, got %q", got.LastCompanyID)
	}
}

func mustRawJSON(t *testing.T, v map[string]any) map[string]json.RawMessage {
	t.Helper()
	out := map[string]json.RawMessage{}
	for k, val := range v {
		raw, err := json.Marshal(val)
		if err != nil {
			t.Fatalf("marshal %s: %v", k, err)
		}
		out[k] = raw
	}
	return out
}
