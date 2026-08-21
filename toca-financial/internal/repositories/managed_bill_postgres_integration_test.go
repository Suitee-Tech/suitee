package repositories

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/config"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
)

func TestManagedBillPostgresTenantScopeCASAndTransactionReuse(t *testing.T) {
	databaseURI := os.Getenv("TOCA_TEST_DATABASE_URI")
	if databaseURI == "" {
		t.Skip("TOCA_TEST_DATABASE_URI is not configured")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.ConnectPostgres(ctx, config.DatabaseConfig{
		URI:         databaseURI,
		ServiceURI:  os.Getenv("DATABASE_URI_SERVICE_TEST"),
		MaxPoolSize: 8,
		MinPoolSize: 0,
	})
	if err != nil {
		t.Fatalf("connect managed bill test postgres: %v", err)
	}
	t.Cleanup(func() { db.Close() })

	tenantA := uuid.NewString()
	tenantB := uuid.NewString()
	chargeID := uuid.NewString()
	transferID := uuid.NewString()
	chargeItemID := uuid.NewString()
	rolledBackItemID := uuid.NewString()
	ctxA := pkgcontext.WithTenantID(ctx, tenantA)
	ctxB := pkgcontext.WithTenantID(ctx, tenantB)

	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(pkgcontext.WithTenantID(context.Background(), tenantA), 10*time.Second)
		defer cleanupCancel()
		if _, cleanupErr := db.Exec(cleanupCtx,
			"DELETE FROM financial.managed_bills WHERE tenant_id = $1 AND source_transfer_id = $2",
			tenantA, transferID); cleanupErr != nil {
			t.Errorf("cleanup managed bills: %v", cleanupErr)
		}
		if _, cleanupErr := db.Exec(cleanupCtx,
			"DELETE FROM financial.transfers WHERE tenant_id = $1 AND id = $2",
			tenantA, transferID); cleanupErr != nil {
			t.Errorf("cleanup managed bill transfer: %v", cleanupErr)
		}
		if _, cleanupErr := db.Exec(cleanupCtx,
			"DELETE FROM financial.charges WHERE tenant_id = $1 AND id = $2",
			tenantA, chargeID); cleanupErr != nil {
			t.Errorf("cleanup managed bill charge: %v", cleanupErr)
		}
	})

	if _, err := db.Exec(ctxA,
		`INSERT INTO financial.charges (id, tenant_id, metadata)
		 VALUES ($1::uuid, $2::uuid, jsonb_build_object(
			'id', ($1::uuid)::text,
			'tenant_id', ($2::uuid)::text
		 ))`,
		chargeID, tenantA); err != nil {
		t.Fatalf("seed managed bill charge: %v", err)
	}
	if _, err := db.Exec(ctxA,
		`INSERT INTO financial.transfers (id, tenant_id, metadata)
		 VALUES ($1::uuid, $2::uuid, jsonb_build_object(
			'id', ($1::uuid)::text,
			'tenant_id', ($2::uuid)::text,
			'source_charge_id', ($3::uuid)::text
		 ))`,
		transferID, tenantA, chargeID); err != nil {
		t.Fatalf("seed managed bill transfer: %v", err)
	}

	repo := NewManagedBillPostgresRepository(db)
	reservedAt := time.Date(2026, time.August, 20, 12, 34, 56, 123_456_789, time.UTC)
	bill := newPostgresManagedBillFixture(t, tenantA, transferID, chargeID, chargeItemID, "managed-bill:"+uuid.NewString(), reservedAt)
	if err := repo.Create(ctxA, bill); err != nil {
		t.Fatalf("create managed bill: %v", err)
	}

	if _, err := db.Exec(ctxA, `
		INSERT INTO financial.managed_bills (
			id, tenant_id, source_transfer_id, source_charge_id, charge_item_id,
			source_key, contract_id, property_id, owner_id, component, creditor,
			description, amount_cents, currency, due_date, competence_month,
			status, version, evidence, reserved_by, approved_by, paid_by,
			reserved_at, approved_at, paid_at, payment_reference,
			payment_journal_source_id, history, created_at, updated_at
		) VALUES (
			$1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
			$6, 'forged-contract', 'forged-property', 'forged-owner',
			'CONDOMINIO', 'Forged creditor', 'Forged pre-paid bill',
			70000, 'BRL', $7::timestamptz::date, '2026-08',
			'PAID', 1, '[]'::jsonb, 'forged-reserver', 'forged-approver',
			'forged-payer', $7::timestamptz, $7::timestamptz, $7::timestamptz,
			'forged-payment', 'forged-journal',
			jsonb_build_array(jsonb_build_object(
				'action', 'reserved', 'actor', 'forged-reserver',
				'at', $7::timestamptz, 'version', 1
			)),
			$7::timestamptz, $7::timestamptz
		)`,
		uuid.NewString(), tenantA, transferID, chargeID, uuid.NewString(),
		"managed-bill:forged:"+uuid.NewString(), reservedAt); err == nil {
		t.Fatal("direct insert in PAID status unexpectedly succeeded")
	} else if !strings.Contains(err.Error(), "managed bill must be inserted as RESERVED version 1") {
		t.Fatalf("direct PAID insert failed for the wrong reason: %v", err)
	}

	if _, err := repo.GetByID(ctxB, tenantB, bill.ID); !errors.Is(err, managed_bill.ErrNotFound) {
		t.Fatalf("cross-tenant GetByID error = %v, want ErrNotFound", err)
	}
	if foreign, err := repo.GetBySourceKey(ctxB, tenantB, bill.SourceKey); err != nil || foreign != nil {
		t.Fatalf("cross-tenant GetBySourceKey = (%+v, %v), want (nil, nil)", foreign, err)
	}

	duplicate := newPostgresManagedBillFixture(t, tenantA, transferID, chargeID, uuid.NewString(), bill.SourceKey, reservedAt)
	if err := repo.Create(ctxA, duplicate); !errors.Is(err, managed_bill.ErrAlreadyExists) {
		t.Fatalf("duplicate source key error = %v, want ErrAlreadyExists", err)
	}

	reservedCents, err := repo.SumActiveReservedCentsByTransfer(ctxA, tenantA, transferID)
	if err != nil {
		t.Fatalf("sum active reservations: %v", err)
	}
	if reservedCents != bill.AmountCents {
		t.Fatalf("active reservation sum = %d, want %d", reservedCents, bill.AmountCents)
	}

	winner, err := repo.GetByID(ctxA, tenantA, bill.ID)
	if err != nil {
		t.Fatalf("load CAS winner: %v", err)
	}
	stale, err := repo.GetByID(ctxA, tenantA, bill.ID)
	if err != nil {
		t.Fatalf("load CAS stale copy: %v", err)
	}
	approvedAt := reservedAt.Add(time.Second)
	if err := winner.Approve("approver-a", approvedAt, managed_bill.Evidence{
		Kind: "approval_note", Reference: "approval-evidence", Actor: "approver-a", At: approvedAt,
	}); err != nil {
		t.Fatalf("approve winner: %v", err)
	}
	if err := stale.Approve("approver-b", approvedAt); err != nil {
		t.Fatalf("approve stale candidate: %v", err)
	}
	if updated, err := repo.UpdateIfVersion(ctxA, winner, 1); err != nil || !updated {
		t.Fatalf("persist CAS winner = (%t, %v), want (true, nil)", updated, err)
	}
	if updated, err := repo.UpdateIfVersion(ctxA, stale, 1); updated || !errors.Is(err, managed_bill.ErrConcurrentModification) {
		t.Fatalf("persist stale CAS = (%t, %v), want (false, ErrConcurrentModification)", updated, err)
	}

	if _, err := db.Exec(ctxA,
		`UPDATE financial.managed_bills
		 SET amount_cents = amount_cents + 1, version = version + 1
		 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
		tenantA, bill.ID); err == nil {
		t.Fatal("direct economic mutation unexpectedly succeeded")
	} else if !strings.Contains(err.Error(), "managed bill economic attributes are immutable") {
		t.Fatalf("direct economic mutation failed for the wrong reason: %v", err)
	}
	if _, err := db.Exec(ctxA,
		`UPDATE financial.managed_bills
		 SET evidence = jsonb_build_array(jsonb_build_object('kind', 'tampered')),
		     history = history || jsonb_build_array(jsonb_build_object(
		         'action', 'evidence_attached', 'actor', 'tampered-actor',
		         'at', updated_at, 'version', version + 1
		     )),
		     version = version + 1
		 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
		tenantA, bill.ID); err == nil {
		t.Fatal("direct evidence rewrite unexpectedly succeeded")
	} else if !strings.Contains(err.Error(), "managed bill evidence entries are immutable") {
		t.Fatalf("direct evidence rewrite failed for the wrong reason: %v", err)
	}
	if _, err := db.Exec(ctxA,
		`UPDATE financial.managed_bills
		 SET approved_by = 'tampered-approver',
		     history = history || jsonb_build_array(jsonb_build_object(
		         'action', 'tampered', 'actor', 'tampered-approver',
		         'at', updated_at, 'version', version + 1
		     )),
		     version = version + 1
		 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
		tenantA, bill.ID); err == nil {
		t.Fatal("direct lifecycle milestone rewrite unexpectedly succeeded")
	} else if !strings.Contains(err.Error(), "managed bill approval milestone is write-once") {
		t.Fatalf("direct lifecycle rewrite failed for the wrong reason: %v", err)
	}
	if _, err := db.Exec(ctxA,
		`UPDATE financial.managed_bills
		 SET version = version + 1
		 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
		tenantA, bill.ID); err == nil {
		t.Fatal("version bump without history append unexpectedly succeeded")
	} else if !strings.Contains(err.Error(), "managed bill history must append exactly one entry") {
		t.Fatalf("history-free version bump failed for the wrong reason: %v", err)
	}

	approved, total, err := repo.List(ctxA, tenantA, managed_bill.Filter{
		SourceTransferID: transferID,
		Status:           managed_bill.StatusApproved,
		Search:           "Condominio",
		Limit:            10,
	})
	if err != nil {
		t.Fatalf("list approved managed bills: %v", err)
	}
	if total != 1 || len(approved) != 1 || approved[0].ID != bill.ID || approved[0].Version != 2 {
		t.Fatalf("approved list = (%d, %+v), want canonical version 2", total, approved)
	}

	rolledBack := newPostgresManagedBillFixture(t, tenantA, transferID, chargeID, rolledBackItemID, "managed-bill:"+uuid.NewString(), reservedAt)
	wantRollback := errors.New("force managed bill rollback")
	err = db.RunInTx(ctxA, func(tx *sqlx.Tx) error {
		if createErr := repo.Create(database.WithTx(ctxA, tx), rolledBack); createErr != nil {
			return createErr
		}
		return wantRollback
	})
	if !errors.Is(err, wantRollback) {
		t.Fatalf("managed bill rollback error = %v, want sentinel", err)
	}
	if _, err := repo.GetByID(ctxA, tenantA, rolledBack.ID); !errors.Is(err, managed_bill.ErrNotFound) {
		t.Fatalf("rolled-back managed bill error = %v, want ErrNotFound", err)
	}
}

func newPostgresManagedBillFixture(
	t *testing.T,
	tenantID, transferID, chargeID, chargeItemID, sourceKey string,
	reservedAt time.Time,
) *managed_bill.ManagedBill {
	t.Helper()
	bill, err := managed_bill.NewReserved(managed_bill.NewReservedInput{
		TenantID:           tenantID,
		SourceKey:          sourceKey,
		SourceTransferID:   transferID,
		SourceChargeID:     chargeID,
		SourceChargeItemID: chargeItemID,
		ContractID:         "contract-" + uuid.NewString(),
		PropertyID:         "property-" + uuid.NewString(),
		OwnerID:            "owner-" + uuid.NewString(),
		Component:          "CONDOMINIO",
		Creditor:           "Condominio Teste",
		Description:        "Conta administrada de teste",
		AmountCents:        70_000,
		DueDate:            reservedAt.AddDate(0, 0, 10),
		CompetenceMonth:    "2026-08",
		ReservedBy:         "operator-test",
		ReservedAt:         reservedAt,
	})
	if err != nil {
		t.Fatalf("build managed bill fixture: %v", err)
	}
	return bill
}
