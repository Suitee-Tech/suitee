package service

import (
	"context"

	"github.com/oginoino/toca-auth/internal/domain/preferences"
)

type PreferencesService struct {
	preferencesRepo preferences.Repository
}

func NewPreferencesService(prefsRepo preferences.Repository) *PreferencesService {
	return &PreferencesService{
		preferencesRepo: prefsRepo,
	}
}

func (s *PreferencesService) GetPreferences(ctx context.Context, accountID string) (*preferences.UserPreferences, error) {
	prefs, err := s.preferencesRepo.GetByAccountID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if prefs == nil {
		// return default preferences
		return &preferences.UserPreferences{
			AccountID:        accountID,
			Language:         "pt-BR",
			Timezone:         "America/Sao_Paulo",
			DateFormat:       "DD/MM/YYYY",
			SessionTimeout:   30,
			TwoFactorEnabled: false,
			FocusMode:        false,
		}, nil
	}
	return prefs, nil
}

func (s *PreferencesService) UpdatePreferences(ctx context.Context, accountID string, req *preferences.UserPreferences) error {
	req.AccountID = accountID
	return s.preferencesRepo.Upsert(ctx, req)
}
