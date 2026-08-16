package services

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
)

// JournalService é o ponto de escrita do ledger de dupla entrada. Ele só
// aceita lançamentos balanceados e nunca edita ou remove uma entrada: a única
// correção é a reversão estruturada, que cria um Entry espelhado e marca o
// original como REVERSED dentro da mesma transação SQL.
type JournalService struct {
	repo journal.Repository
	db   *database.PostgresDB
}

// NewJournalService constrói o serviço de journal.
func NewJournalService(repo journal.Repository) *JournalService {
	return &JournalService{repo: repo}
}

// WithDB injeta o banco para tornar a reversão atômica.
func (s *JournalService) WithDB(db *database.PostgresDB) *JournalService {
	s.db = db
	return s
}

// Create valida e persiste um lançamento. Um lançamento já persistido sob o
// mesmo source_event_id é tratado como idempotente e não duplica.
func (s *JournalService) Create(ctx context.Context, entry *journal.Entry) error {
	if entry == nil {
		return fmt.Errorf("journal entry is required")
	}
	if !entry.Balanced() {
		return fmt.Errorf("%w: entry must be balanced", journal.ErrUnbalanced)
	}
	if entry.Status != journal.StatusPosted {
		return fmt.Errorf("only POSTED entries can be created")
	}
	if err := s.repo.Create(ctx, entry); err != nil {
		return err
	}
	return nil
}

// CreateWithSourceEventID vincula o lançamento a um fato econômico e torna a
// persistência idempotente por source_event_id.
func (s *JournalService) CreateWithSourceEventID(ctx context.Context, sourceEventID string, entry *journal.Entry) error {
	if strings.TrimSpace(sourceEventID) != "" && entry != nil {
		entry.SourceEventID = sourceEventID
	}
	err := s.Create(ctx, entry)
	if errors.Is(err, journal.ErrEntryAlreadyExists) {
		return nil
	}
	return err
}

// Reverse cria um lançamento de reversão balanceado para uma entrada POSTED e
// marca a original como REVERSED, atomicamente. Rechamadas idempotentes
// retornam o lançamento de reversão já existente.
func (s *JournalService) Reverse(ctx context.Context, id, tenantID, reason, operatorID string) (*journal.Entry, error) {
	if s.db != nil && database.TxFromCtx(ctx) == nil {
		var reversed *journal.Entry
		err := s.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
			var err error
			reversed, err = s.reverse(database.WithTx(ctx, tx), id, tenantID, reason, operatorID)
			return err
		})
		return reversed, err
	}
	return s.reverse(ctx, id, tenantID, reason, operatorID)
}

func (s *JournalService) reverse(ctx context.Context, id, tenantID, reason, operatorID string) (*journal.Entry, error) {
	original, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if original == nil || original.TenantID != tenantID {
		return nil, fmt.Errorf("journal entry not found")
	}

	reversalSourceEventID := events.DeriveNotificationID("journal.reversal", tenantID, original.ID)
	if existing, err := s.repo.GetBySourceEventID(ctx, tenantID, reversalSourceEventID); err != nil {
		return nil, fmt.Errorf("lookup existing reversal: %w", err)
	} else if existing != nil {
		return existing, nil
	}

	reversed, err := original.Reverse(reason, operatorID)
	if err != nil {
		return nil, err
	}
	reversed.SourceEventID = reversalSourceEventID

	expectedUpdatedAt := original.UpdatedAt
	if err := original.MarkReversed(); err != nil {
		return nil, err
	}
	updated, err := s.repo.UpdateStatus(ctx, original, expectedUpdatedAt)
	if err != nil {
		return nil, err
	}
	if !updated {
		return nil, fmt.Errorf("journal entry was modified concurrently")
	}

	if err := s.repo.Create(ctx, reversed); err != nil {
		if errors.Is(err, journal.ErrEntryAlreadyExists) {
			if canonical, getErr := s.repo.GetBySourceEventID(ctx, tenantID, reversalSourceEventID); getErr == nil && canonical != nil {
				return canonical, nil
			}
		}
		return nil, fmt.Errorf("failed to create reversal entry: %w", err)
	}
	return reversed, nil
}

// GetByID expõe a leitura por ID com isolamento por tenant.
func (s *JournalService) GetByID(ctx context.Context, tenantID, id string) (*journal.Entry, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

// GetBySourceEventID expõe a leitura por fato econômico.
func (s *JournalService) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*journal.Entry, error) {
	return s.repo.GetBySourceEventID(ctx, tenantID, sourceEventID)
}

// List pagina os lançamentos de um tenant (opcionalmente por contrato).
func (s *JournalService) List(ctx context.Context, tenantID, contractID string, limit, offset int64) ([]*journal.Entry, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, limit, offset)
}

// AccountBalance expõe o saldo de uma conta para um tenant (débito positivo,
// crédito negativo em centavos).
func (s *JournalService) AccountBalance(ctx context.Context, tenantID string, account journal.Account) (int64, error) {
	return s.repo.AccountBalance(ctx, tenantID, account)
}
