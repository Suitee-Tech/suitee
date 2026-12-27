package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca/pkg/database"
)

const defaultFallbackRole = "corretor"

type tenantSettingsPostgresRepository struct {
	db *database.PostgresDB
}

func NewTenantSettingsPostgresRepository(db *database.PostgresDB) *tenantSettingsPostgresRepository {
	return &tenantSettingsPostgresRepository{db: db}
}

// GetByTenantID, GetDefaultRole, and GetAccessProfileBaseRole run via the service pool
// because SwitchContext and AcceptInvitation resolve target company policies while the
// incoming JWT still holds personal-scope claims (or none). Real database errors propagate.
func (r *tenantSettingsPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (map[string]interface{}, error) {
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantID).Scan(&metadata)
	if err != nil {
		if database.IsNoRows(err) {
			return map[string]interface{}{}, nil
		}
		return nil, fmt.Errorf("get tenant settings: %w", err)
	}

	var out map[string]interface{}
	if err := json.Unmarshal(metadata, &out); err != nil {
		return nil, err
	}
	if out == nil {
		out = map[string]interface{}{}
	}
	return out, nil
}

func (r *tenantSettingsPostgresRepository) GetDefaultRole(ctx context.Context, tenantID string) (string, error) {
	var role sql.NullString
	err := r.db.QueryServiceRow(ctx, `
		SELECT COALESCE(metadata->>'defaultRole', metadata->>'default_role')
		FROM core.role_permissions
		WHERE tenant_id = $1
		LIMIT 1
	`, tenantID).Scan(&role)
	if err != nil {
		if database.IsNoRows(err) {
			return defaultFallbackRole, nil
		}
		return "", fmt.Errorf("get default role: %w", err)
	}
	if !role.Valid || role.String == "" {
		return defaultFallbackRole, nil
	}
	return role.String, nil
}

// GetAccessProfileBaseRole devolve o PAPEL DO CATÁLOGO em que um PERFIL DE
// ACESSO personalizado se baseia (`customRoles[].baseRole`), ou "" quando o id
// não é um perfil do tenant.
//
// Por que o toca-auth lê isto: é ele quem EMITE o token do contexto da empresa
// (`functional_role`). Quando o papel do membro é um perfil (`cr_…`), o papel
// base precisa viajar junto — é o que permite aos serviços decidirem
// VISIBILIDADE (carteira x tenant) para quem tem perfil personalizado, sem uma
// consulta ao core por requisição. Mesmo padrão cross-schema já usado por
// GetDefaultRole.
func (r *tenantSettingsPostgresRepository) GetAccessProfileBaseRole(ctx context.Context, tenantID, profileID string) (string, error) {
	if profileID == "" {
		return "", nil
	}
	var base sql.NullString
	err := r.db.QueryServiceRow(ctx, `
		SELECT COALESCE(profile->>'baseRole', profile->>'base_role')
		FROM core.role_permissions rp
		CROSS JOIN LATERAL jsonb_array_elements(COALESCE(rp.metadata->'customRoles', '[]'::jsonb)) AS profile
		WHERE rp.tenant_id = $1::uuid AND profile->>'id' = $2
		LIMIT 1
	`, tenantID, profileID).Scan(&base)
	if err != nil {
		if database.IsNoRows(err) {
			return "", nil
		}
		return "", fmt.Errorf("get access profile base role: %w", err)
	}
	if !base.Valid {
		return "", nil
	}
	return base.String, nil
}

// GetApprovalPolicy reads the typed, versioned policy stored inside
// toca_auth.tenant_settings.metadata. The bool distinguishes a persisted
// tenant policy from the platform default selected by the service layer.
func (r *tenantSettingsPostgresRepository) GetApprovalPolicy(ctx context.Context, tenantID string) (tenantsettings.ApprovalPolicy, bool, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata -> 'approval_policy'
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1::uuid AND deleted_at IS NULL
	`, tenantID).Scan(&raw)
	if err != nil {
		if database.IsNoRows(err) {
			return tenantsettings.ApprovalPolicy{}, false, nil
		}
		return tenantsettings.ApprovalPolicy{}, false, fmt.Errorf("get approval policy: %w", err)
	}
	if len(raw) == 0 || string(raw) == "null" {
		return tenantsettings.ApprovalPolicy{}, false, nil
	}

	var policy tenantsettings.ApprovalPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.ApprovalPolicy{}, false, fmt.Errorf("decode approval policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.ApprovalPolicy{}, false, fmt.Errorf("invalid persisted approval policy: %w", err)
	}
	return policy, true, nil
}

// UpsertApprovalPolicy writes a complete v1 policy and atomically increments
// its tenant revision. Keeping the increment in Postgres prevents concurrent
// settings updates from publishing the same revision.
func (r *tenantSettingsPostgresRepository) UpsertApprovalPolicy(
	ctx context.Context,
	tenantID string,
	enabled bool,
	thresholdBRL float64,
	updatedBy string,
) (tenantsettings.ApprovalPolicy, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
		VALUES (
			$1::uuid,
			jsonb_build_object(
				'approval_policy', jsonb_build_object(
					'schema_version', 1,
					'revision', 1,
					'enabled', $2::boolean,
					'threshold_brl', $3::numeric,
					'target_statuses', jsonb_build_array('ANALYSIS', 'CONTRACT'),
					'required_permission', 'deals:approve',
					'updated_at', NOW(),
					'updated_by', $4::text
				)
			)
		)
		ON CONFLICT (tenant_id) DO UPDATE SET
			metadata = jsonb_set(
				COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
				'{approval_policy}',
				jsonb_build_object(
					'schema_version', 1,
					'revision', CASE
						WHEN (toca_auth.tenant_settings.metadata #>> '{approval_policy,revision}') ~ '^[0-9]+$'
						THEN (toca_auth.tenant_settings.metadata #>> '{approval_policy,revision}')::bigint + 1
						ELSE 1
					END,
					'enabled', EXCLUDED.metadata #> '{approval_policy,enabled}',
					'threshold_brl', EXCLUDED.metadata #> '{approval_policy,threshold_brl}',
					'target_statuses', jsonb_build_array('ANALYSIS', 'CONTRACT'),
					'required_permission', 'deals:approve',
					'updated_at', NOW(),
					'updated_by', $4::text
				),
				true
			),
			updated_at = NOW(),
			deleted_at = NULL
		RETURNING metadata -> 'approval_policy'
	`, tenantID, enabled, thresholdBRL, updatedBy).Scan(&raw)
	if err != nil {
		return tenantsettings.ApprovalPolicy{}, fmt.Errorf("upsert approval policy: %w", err)
	}

	var policy tenantsettings.ApprovalPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.ApprovalPolicy{}, fmt.Errorf("decode updated approval policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.ApprovalPolicy{}, fmt.Errorf("invalid updated approval policy: %w", err)
	}
	return policy, nil
}

// GetSecurityPolicy lê a política de segurança versionada em toca_auth.tenant_settings.metadata.
func (r *tenantSettingsPostgresRepository) GetSecurityPolicy(ctx context.Context, tenantID string) (tenantsettings.SecurityPolicy, bool, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata -> 'security_policy'
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1::uuid AND deleted_at IS NULL
	`, tenantID).Scan(&raw)
	if err != nil {
		if database.IsNoRows(err) {
			return tenantsettings.SecurityPolicy{}, false, nil
		}
		return tenantsettings.SecurityPolicy{}, false, fmt.Errorf("get security policy: %w", err)
	}
	if len(raw) == 0 || string(raw) == "null" {
		return tenantsettings.SecurityPolicy{}, false, nil
	}

	var policy tenantsettings.SecurityPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.SecurityPolicy{}, false, fmt.Errorf("decode security policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.SecurityPolicy{}, false, fmt.Errorf("invalid persisted security policy: %w", err)
	}
	return policy, true, nil
}

// UpsertSecurityPolicy persiste a política de segurança v1 e incrementa a revisão atomicamente.
func (r *tenantSettingsPostgresRepository) UpsertSecurityPolicy(
	ctx context.Context,
	tenantID string,
	require2FA bool,
	updatedBy string,
) (tenantsettings.SecurityPolicy, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
		VALUES (
			$1::uuid,
			jsonb_build_object(
				'security_policy', jsonb_build_object(
					'schema_version', 1,
					'revision', 1,
					'require_2fa', $2::boolean,
					'updated_at', NOW(),
					'updated_by', $3::text
				)
			)
		)
		ON CONFLICT (tenant_id) DO UPDATE SET
			metadata = jsonb_set(
				COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
				'{security_policy}',
				jsonb_build_object(
					'schema_version', 1,
					'revision', CASE
						WHEN (toca_auth.tenant_settings.metadata #>> '{security_policy,revision}') ~ '^[0-9]+$'
						THEN (toca_auth.tenant_settings.metadata #>> '{security_policy,revision}')::bigint + 1
						ELSE 1
					END,
					'require_2fa', EXCLUDED.metadata #> '{security_policy,require_2fa}',
					'updated_at', NOW(),
					'updated_by', $3::text
				),
				true
			),
			updated_at = NOW(),
			deleted_at = NULL
		RETURNING metadata -> 'security_policy'
	`, tenantID, require2FA, updatedBy).Scan(&raw)
	if err != nil {
		return tenantsettings.SecurityPolicy{}, fmt.Errorf("upsert security policy: %w", err)
	}

	var policy tenantsettings.SecurityPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.SecurityPolicy{}, fmt.Errorf("decode updated security policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.SecurityPolicy{}, fmt.Errorf("invalid updated security policy: %w", err)
	}
	return policy, nil
}

// GetAnalysisPolicy lê a política versionada de análise (due diligence) em
// toca_auth.tenant_settings.metadata.
func (r *tenantSettingsPostgresRepository) GetAnalysisPolicy(ctx context.Context, tenantID string) (tenantsettings.AnalysisPolicy, bool, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata -> 'analysis_policy'
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1::uuid AND deleted_at IS NULL
	`, tenantID).Scan(&raw)
	if err != nil {
		if database.IsNoRows(err) {
			return tenantsettings.AnalysisPolicy{}, false, nil
		}
		return tenantsettings.AnalysisPolicy{}, false, fmt.Errorf("get analysis policy: %w", err)
	}
	if len(raw) == 0 || string(raw) == "null" {
		return tenantsettings.AnalysisPolicy{}, false, nil
	}

	var policy tenantsettings.AnalysisPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.AnalysisPolicy{}, false, fmt.Errorf("decode analysis policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.AnalysisPolicy{}, false, fmt.Errorf("invalid persisted analysis policy: %w", err)
	}
	return policy, true, nil
}

// UpsertAnalysisPolicy persiste a política de análise v1 e incrementa a revisão atomicamente.
func (r *tenantSettingsPostgresRepository) UpsertAnalysisPolicy(
	ctx context.Context,
	tenantID string,
	spouseInheritsPrincipal bool,
	rules tenantsettings.AnalysisPolicyRules,
	updatedBy string,
) (tenantsettings.AnalysisPolicy, error) {
	rulesJSON, err := json.Marshal(rules)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("marshal analysis policy rules: %w", err)
	}

	var raw []byte
	err = r.db.QueryServiceRow(ctx, `
		INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
		VALUES (
			$1::uuid,
			jsonb_build_object(
				'analysis_policy', jsonb_build_object(
					'schema_version', 1,
					'revision', 1,
					'spouse_inherits_principal', $2::boolean,
					'spouse_inherits_by_deal_type', jsonb_build_object('SALE', $2::boolean, 'RENT', $2::boolean),
					'rules', $3::jsonb,
					'updated_at', NOW(),
					'updated_by', $4::text
				)
			)
		)
		ON CONFLICT (tenant_id) DO UPDATE SET
			metadata = jsonb_set(
				COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
				'{analysis_policy}',
				jsonb_build_object(
					'schema_version', 1,
					'revision', CASE
						WHEN (toca_auth.tenant_settings.metadata #>> '{analysis_policy,revision}') ~ '^[0-9]+$'
						THEN (toca_auth.tenant_settings.metadata #>> '{analysis_policy,revision}')::bigint + 1
						ELSE 1
					END,
					'spouse_inherits_principal', EXCLUDED.metadata #> '{analysis_policy,spouse_inherits_principal}',
					'spouse_inherits_by_deal_type', EXCLUDED.metadata #> '{analysis_policy,spouse_inherits_by_deal_type}',
					'rules', EXCLUDED.metadata #> '{analysis_policy,rules}',
					'updated_at', NOW(),
					'updated_by', $4::text
				),
				true
			),
			updated_at = NOW(),
			deleted_at = NULL
		RETURNING metadata -> 'analysis_policy'
	`, tenantID, spouseInheritsPrincipal, string(rulesJSON), updatedBy).Scan(&raw)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("upsert analysis policy: %w", err)
	}

	var policy tenantsettings.AnalysisPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("decode updated analysis policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("invalid updated analysis policy: %w", err)
	}
	return policy, nil
}

// UpsertAnalysisPolicyScope updates ONLY one deal-type slice ("SALE" or "RENT")
// inside metadata.analysis_policy so Sale and Rent rules can evolve independently
// under separate permissions without overwriting each other.
func (r *tenantSettingsPostgresRepository) UpsertAnalysisPolicyScope(
	ctx context.Context,
	tenantID string,
	dealType string,
	spouseInherits bool,
	rules tenantsettings.AnalysisRoleRules,
	updatedBy string,
) (tenantsettings.AnalysisPolicy, error) {
	defaults := tenantsettings.DefaultAnalysisPolicy()
	defaults.Rules[dealType] = rules
	defaults.SpouseInheritsByDealType[dealType] = spouseInherits
	defaultJSON, err := json.Marshal(defaults)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("marshal default analysis policy: %w", err)
	}
	scopeRulesJSON, err := json.Marshal(rules)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("marshal scope analysis rules: %w", err)
	}

	var raw []byte
	err = r.db.QueryServiceRow(ctx, `
		INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
		VALUES (
			$1::uuid,
			jsonb_build_object(
				'analysis_policy',
				jsonb_set($2::jsonb, '{revision}', '1'::jsonb, true)
					|| jsonb_build_object('updated_at', NOW(), 'updated_by', $5::text)
			)
		)
		ON CONFLICT (tenant_id) DO UPDATE SET
			metadata = jsonb_set(
				COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
				'{analysis_policy}',
				jsonb_set(
					jsonb_set(
						jsonb_set(
							COALESCE(toca_auth.tenant_settings.metadata -> 'analysis_policy', $2::jsonb),
							'{spouse_inherits_by_deal_type}',
							COALESCE(
								toca_auth.tenant_settings.metadata #> '{analysis_policy,spouse_inherits_by_deal_type}',
								jsonb_build_object(
									'SALE', COALESCE((toca_auth.tenant_settings.metadata #>> '{analysis_policy,spouse_inherits_principal}')::boolean, true),
									'RENT', COALESCE((toca_auth.tenant_settings.metadata #>> '{analysis_policy,spouse_inherits_principal}')::boolean, true)
								)
							),
							true
						),
						ARRAY['spouse_inherits_by_deal_type', $3::text],
						to_jsonb($4::boolean),
						true
					),
					ARRAY['rules', $3::text],
					$6::jsonb,
					true
				) || jsonb_build_object(
					'schema_version', 1,
					'revision', CASE
						WHEN (toca_auth.tenant_settings.metadata #>> '{analysis_policy,revision}') ~ '^[0-9]+$'
						THEN (toca_auth.tenant_settings.metadata #>> '{analysis_policy,revision}')::bigint + 1
						ELSE 1
					END,
					'updated_at', NOW(),
					'updated_by', $5::text
				),
				true
			),
			updated_at = NOW(),
			deleted_at = NULL
		RETURNING metadata -> 'analysis_policy'
	`, tenantID, string(defaultJSON), dealType, spouseInherits, updatedBy, string(scopeRulesJSON)).Scan(&raw)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("upsert analysis policy scope %s: %w", dealType, err)
	}

	var policy tenantsettings.AnalysisPolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("decode updated analysis policy scope: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("invalid updated analysis policy scope: %w", err)
	}
	return policy, nil
}

// GetGuaranteePolicy lê a política versionada de garantias locatícias em
// toca_auth.tenant_settings.metadata.
func (r *tenantSettingsPostgresRepository) GetGuaranteePolicy(ctx context.Context, tenantID string) (tenantsettings.GuaranteePolicy, bool, error) {
	var raw []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata -> 'guarantee_policy'
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1::uuid AND deleted_at IS NULL
	`, tenantID).Scan(&raw)
	if err != nil {
		if database.IsNoRows(err) {
			return tenantsettings.GuaranteePolicy{}, false, nil
		}
		return tenantsettings.GuaranteePolicy{}, false, fmt.Errorf("get guarantee policy: %w", err)
	}
	if len(raw) == 0 || string(raw) == "null" {
		return tenantsettings.GuaranteePolicy{}, false, nil
	}

	var policy tenantsettings.GuaranteePolicy
	if err := json.Unmarshal(raw, &policy); err != nil {
		return tenantsettings.GuaranteePolicy{}, false, fmt.Errorf("decode guarantee policy: %w", err)
	}
	policy.Source = "tenant_settings"
	if err := policy.Validate(); err != nil {
		return tenantsettings.GuaranteePolicy{}, false, fmt.Errorf("invalid persisted guarantee policy: %w", err)
	}
	return policy, true, nil
}

// UpsertGuaranteePolicy persiste a política de garantias v1 e incrementa a
// revisão atomicamente, aplicando lock otimista quando expectedRevision é informado.
func (r *tenantSettingsPostgresRepository) UpsertGuaranteePolicy(
	ctx context.Context,
	tenantID string,
	policy tenantsettings.GuaranteePolicy,
	updatedBy string,
	expectedRevision *int64,
) (tenantsettings.GuaranteePolicy, error) {
	policy.SchemaVersion = tenantsettings.GuaranteePolicySchemaVersion
	policy.Revision = 1
	policy.UpdatedBy = updatedBy
	policy.Source = ""
	payloadJSON, err := json.Marshal(policy)
	if err != nil {
		return tenantsettings.GuaranteePolicy{}, fmt.Errorf("marshal guarantee policy: %w", err)
	}

	var raw []byte
	if expectedRevision != nil && *expectedRevision > 0 {
		err = r.db.QueryServiceRow(ctx, `
			UPDATE toca_auth.tenant_settings
			SET metadata = jsonb_set(
					COALESCE(metadata, '{}'::jsonb),
					'{guarantee_policy}',
					$2::jsonb || jsonb_build_object(
						'schema_version', 1,
						'revision', $4::bigint + 1,
						'updated_at', NOW(),
						'updated_by', $3::text
					),
					true
				),
				updated_at = NOW(),
				deleted_at = NULL
			WHERE tenant_id = $1::uuid
			  AND deleted_at IS NULL
			  AND CASE
				WHEN (metadata #>> '{guarantee_policy,revision}') ~ '^[0-9]+$'
				THEN (metadata #>> '{guarantee_policy,revision}')::bigint
				ELSE 0
			  END = $4::bigint
			RETURNING metadata -> 'guarantee_policy'
		`, tenantID, string(payloadJSON), updatedBy, *expectedRevision).Scan(&raw)
		if err != nil {
			if database.IsNoRows(err) {
				return tenantsettings.GuaranteePolicy{}, tenantsettings.ErrGuaranteePolicyConflict
			}
			return tenantsettings.GuaranteePolicy{}, fmt.Errorf("upsert guarantee policy: %w", err)
		}
	} else if expectedRevision != nil && *expectedRevision == 0 {
		err = r.db.QueryServiceRow(ctx, `
			INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
			VALUES (
				$1::uuid,
				jsonb_build_object(
					'guarantee_policy',
					$2::jsonb || jsonb_build_object('schema_version', 1, 'revision', 1, 'updated_at', NOW(), 'updated_by', $3::text)
				)
			)
			ON CONFLICT (tenant_id) DO UPDATE SET
				metadata = jsonb_set(
					COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
					'{guarantee_policy}',
					$2::jsonb || jsonb_build_object(
						'schema_version', 1,
						'revision', 1,
						'updated_at', NOW(),
						'updated_by', $3::text
					),
					true
				),
				updated_at = NOW(),
				deleted_at = NULL
			WHERE CASE
				WHEN (toca_auth.tenant_settings.metadata #>> '{guarantee_policy,revision}') ~ '^[0-9]+$'
				THEN (toca_auth.tenant_settings.metadata #>> '{guarantee_policy,revision}')::bigint
				ELSE 0
			  END = 0
			RETURNING metadata -> 'guarantee_policy'
		`, tenantID, string(payloadJSON), updatedBy).Scan(&raw)
		if err != nil {
			if database.IsNoRows(err) {
				return tenantsettings.GuaranteePolicy{}, tenantsettings.ErrGuaranteePolicyConflict
			}
			return tenantsettings.GuaranteePolicy{}, fmt.Errorf("upsert guarantee policy: %w", err)
		}
	} else {
		err = r.db.QueryServiceRow(ctx, `
			INSERT INTO toca_auth.tenant_settings (tenant_id, metadata)
			VALUES (
				$1::uuid,
				jsonb_build_object(
					'guarantee_policy',
					$2::jsonb || jsonb_build_object('schema_version', 1, 'revision', 1, 'updated_at', NOW(), 'updated_by', $3::text)
				)
			)
			ON CONFLICT (tenant_id) DO UPDATE SET
				metadata = jsonb_set(
					COALESCE(toca_auth.tenant_settings.metadata, '{}'::jsonb),
					'{guarantee_policy}',
					$2::jsonb || jsonb_build_object(
						'schema_version', 1,
						'revision', CASE
							WHEN (toca_auth.tenant_settings.metadata #>> '{guarantee_policy,revision}') ~ '^[0-9]+$'
							THEN (toca_auth.tenant_settings.metadata #>> '{guarantee_policy,revision}')::bigint + 1
							ELSE 1
						END,
						'updated_at', NOW(),
						'updated_by', $3::text
					),
					true
				),
				updated_at = NOW(),
				deleted_at = NULL
			RETURNING metadata -> 'guarantee_policy'
		`, tenantID, string(payloadJSON), updatedBy).Scan(&raw)
		if err != nil {
			return tenantsettings.GuaranteePolicy{}, fmt.Errorf("upsert guarantee policy: %w", err)
		}
	}

	var updated tenantsettings.GuaranteePolicy
	if err := json.Unmarshal(raw, &updated); err != nil {
		return tenantsettings.GuaranteePolicy{}, fmt.Errorf("decode updated guarantee policy: %w", err)
	}
	updated.Source = "tenant_settings"
	if err := updated.Validate(); err != nil {
		return tenantsettings.GuaranteePolicy{}, fmt.Errorf("invalid updated guarantee policy: %w", err)
	}
	return updated, nil
}
