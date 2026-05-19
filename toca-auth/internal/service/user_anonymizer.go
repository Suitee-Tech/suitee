package service

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/gdpr"
)

// UserAnonymizer implements gdpr.Anonymizer para auth.accounts. Substitui
// PII no User struct (FirstName/LastName/FullName/Email/Phone) pelo
// hash determinístico de gdpr.HashIdentifier. Issue #476.
//
// Por que aqui (no toca-auth) e não cross-service?
//   - auth.accounts é a fonte canônica de identidade pessoal — quando
//     anonimizamos AccountID, o User (LeadAnonymizer já cobre crm.leads)
//     se aposenta sem deixar pegada PII.
//   - Outros services usam o accountID como FK; preservamos o ID (assim
//     joins históricos não quebram) e só zeramos os campos identificáveis.
//
// Campos anonimizados (quando preenchidos):
//   - metadata->'individual'->>'firstname'/'lastname'/'fullname'
//   - metadata->'individual'->>'email'
//   - metadata->'individual'->>'phone'
//   - metadata->'individual'->>'bio'
//   - metadata->'individual'->'address' completo (zerado)
//   - metadata->'individual'->'banking' completo (zerado)
//
// Campos preservados:
//   - id (account_id)
//   - type (Individual vs Company)
//   - timestamps
//
// Idempotente: re-runs com mesmo accountID já anonimizado é no-op.
type UserAnonymizer struct {
	db *database.PostgresDB
}

func NewUserAnonymizer(db *database.PostgresDB) *UserAnonymizer {
	return &UserAnonymizer{db: db}
}

func (a *UserAnonymizer) Domain() string { return "auth.account" }

func (a *UserAnonymizer) Anonymize(ctx context.Context, accountID string) (int, error) {
	if a == nil || a.db == nil || a.db.ServicePool == nil {
		return 0, nil
	}
	if accountID == "" {
		return 0, fmt.Errorf("account_id required")
	}

	// Lê o metadata JSON inteiro pra preservar campos não-PII (que
	// queremos manter — type, is_active, audit timestamps etc.) e
	// substituir cirurgicamente os campos PII em sub-paths conhecidos.
	const selectQuery = `
		SELECT metadata
		  FROM auth.accounts
		 WHERE id = $1::uuid
		   AND deleted_at IS NULL
	`
	var raw []byte
	err := a.db.ServicePool.QueryRow(ctx, selectQuery, accountID).Scan(&raw)
	if err != nil {
		// Não-existente é no-op (LGPD: deletar conta inexistente é OK).
		return 0, nil
	}

	var blob map[string]interface{}
	if err := json.Unmarshal(raw, &blob); err != nil {
		return 0, fmt.Errorf("parse account metadata: %w", err)
	}

	touched := 0
	if individual, ok := blob["individual"].(map[string]interface{}); ok {
		// PII text fields → hash determinístico.
		for _, key := range []string{"firstname", "lastname", "fullname", "email", "phone", "bio"} {
			if v, ok := individual[key].(string); ok && v != "" && !gdpr.IsAnonymized(v) {
				individual[key] = gdpr.HashIdentifier(v)
				touched++
			}
		}
		// Address e Banking — limpar inteiro (não fazem sentido como hash).
		// Banking especificamente é sensível: zerar evita re-uso indevido.
		if _, ok := individual["address"]; ok {
			individual["address"] = map[string]interface{}{}
			touched++
		}
		if _, ok := individual["banking"]; ok {
			individual["banking"] = map[string]interface{}{}
			touched++
		}
		// avatar_url → zerar (era PII via storage).
		if v, ok := individual["avatar_url"].(string); ok && v != "" {
			individual["avatar_url"] = ""
			touched++
		}
		// Marcar inativo — login bloqueado.
		individual["is_active"] = false
		blob["individual"] = individual
	}

	// Tag a nível de account pra audit/queries futuras saberem que o
	// row foi anonimizado e não tentar usar como dado vivo.
	blob["anonymized_at"] = "now()" // será substituído pelo SQL abaixo
	blob["is_active"] = false

	if touched == 0 {
		return 0, nil // tudo já anonimizado, no-op idempotente
	}

	newRaw, err := json.Marshal(blob)
	if err != nil {
		return 0, fmt.Errorf("marshal updated metadata: %w", err)
	}

	const updateQuery = `
		UPDATE auth.accounts
		   SET metadata = $2::jsonb || jsonb_build_object('anonymized_at', NOW()),
		       updated_at = NOW()
		 WHERE id = $1::uuid
	`
	if _, err := a.db.ServicePool.Exec(ctx, updateQuery, accountID, string(newRaw)); err != nil {
		return touched, fmt.Errorf("update auth.accounts: %w", err)
	}
	return touched, nil
}
