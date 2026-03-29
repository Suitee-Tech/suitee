package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedFinancial(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-financial...")

	now := time.Now()

	// Charges for Contract01 (rent - Studio Pinheiros, R$3.500/mês)
	// Feb 2026 to Mar 2026 = 2 months paid + current month pending
	charges := []interface{}{
		// Contract01 charges
		bson.M{
			"_id": "chg-mock-001", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "RENT", "description": "Aluguel - Fevereiro 2026",
			"reference_month": "2026-02", "amount": 3500.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3500.0,
			"due_date": t(2026, 2, 5), "paid_at": tp(2026, 2, 4), "paid_amount": floatp(3500.0),
			"payment_method": "pix", "status": "PAID",
			"created_at": t(2026, 1, 25), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-002", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "RENT", "description": "Aluguel - Março 2026",
			"reference_month": "2026-03", "amount": 3500.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3500.0,
			"due_date": t(2026, 3, 5), "paid_at": tp(2026, 3, 5), "paid_amount": floatp(3500.0),
			"payment_method": "pix", "status": "PAID",
			"created_at": t(2026, 2, 25), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-003", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "RENT", "description": "Aluguel - Abril 2026",
			"reference_month": "2026-04", "amount": 3500.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3500.0,
			"due_date": t(2026, 4, 5), "status": "PENDING",
			"created_at": t(2026, 3, 25), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-004", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "CONDOMINIO", "description": "Condomínio - Fevereiro 2026",
			"reference_month": "2026-02", "amount": 600.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 600.0,
			"due_date": t(2026, 2, 10), "paid_at": tp(2026, 2, 9), "paid_amount": floatp(600.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 1, 25), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-005", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "CONDOMINIO", "description": "Condomínio - Março 2026",
			"reference_month": "2026-03", "amount": 600.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 600.0,
			"due_date": t(2026, 3, 10), "paid_at": tp(2026, 3, 10), "paid_amount": floatp(600.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 2, 25), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-006", "tenant_id": TenantID, "contract_id": Contract01,
			"tenant_party_id": Lead13, "owner_id": Lead03, "property_id": Prop03,
			"type": "CONDOMINIO", "description": "Condomínio - Abril 2026",
			"reference_month": "2026-04", "amount": 600.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 600.0,
			"due_date": t(2026, 4, 10), "status": "PENDING",
			"created_at": t(2026, 3, 25), "updated_at": now,
		},

		// Contract02 charges (rent - Batel, R$3.200/mês)
		bson.M{
			"_id": "chg-mock-007", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Novembro 2025",
			"reference_month": "2025-11", "amount": 3200.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3200.0,
			"due_date": t(2025, 11, 20), "paid_at": tp(2025, 11, 19), "paid_amount": floatp(3200.0),
			"payment_method": "pix", "status": "PAID",
			"created_at": t(2025, 11, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-008", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Dezembro 2025",
			"reference_month": "2025-12", "amount": 3200.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3200.0,
			"due_date": t(2025, 12, 20), "paid_at": tp(2025, 12, 20), "paid_amount": floatp(3200.0),
			"payment_method": "pix", "status": "PAID",
			"created_at": t(2025, 12, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-009", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Janeiro 2026",
			"reference_month": "2026-01", "amount": 3200.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3200.0,
			"due_date": t(2026, 1, 20), "paid_at": tp(2026, 1, 22), "paid_amount": floatp(3200.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 1, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-010", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Fevereiro 2026",
			"reference_month": "2026-02", "amount": 3200.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3200.0,
			"due_date": t(2026, 2, 20), "paid_at": tp(2026, 2, 20), "paid_amount": floatp(3200.0),
			"payment_method": "pix", "status": "PAID",
			"created_at": t(2026, 2, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-011", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Março 2026",
			"reference_month": "2026-03", "amount": 3200.0, "late_fee": 64.0, "interest": 32.0, "discount": 0, "total_amount": 3296.0,
			"due_date": t(2026, 3, 20), "status": "OVERDUE",
			"created_at": t(2026, 3, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-012", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "RENT", "description": "Aluguel - Abril 2026",
			"reference_month": "2026-04", "amount": 3200.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 3200.0,
			"due_date": t(2026, 4, 20), "status": "PENDING",
			"created_at": t(2026, 4, 1), "updated_at": now,
		},
		// IPTU charges
		bson.M{
			"_id": "chg-mock-013", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "IPTU", "description": "IPTU - 1ª Parcela 2026",
			"reference_month": "2026-01", "amount": 450.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 450.0,
			"due_date": t(2026, 1, 15), "paid_at": tp(2026, 1, 14), "paid_amount": floatp(450.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 1, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-014", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "IPTU", "description": "IPTU - 2ª Parcela 2026",
			"reference_month": "2026-02", "amount": 450.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 450.0,
			"due_date": t(2026, 2, 15), "paid_at": tp(2026, 2, 15), "paid_amount": floatp(450.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 2, 1), "updated_at": now,
		},
		bson.M{
			"_id": "chg-mock-015", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "IPTU", "description": "IPTU - 3ª Parcela 2026",
			"reference_month": "2026-03", "amount": 450.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 450.0,
			"due_date": t(2026, 3, 15), "status": "PENDING",
			"created_at": t(2026, 3, 1), "updated_at": now,
		},
		// Condominium for Contract02
		bson.M{
			"_id": "chg-mock-016", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "CONDOMINIO", "description": "Condomínio - Março 2026",
			"reference_month": "2026-03", "amount": 700.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 700.0,
			"due_date": t(2026, 3, 10), "paid_at": tp(2026, 3, 10), "paid_amount": floatp(700.0),
			"payment_method": "boleto", "status": "PAID",
			"created_at": t(2026, 2, 25), "updated_at": now,
		},
		// Maintenance charge
		bson.M{
			"_id": "chg-mock-017", "tenant_id": TenantID, "contract_id": Contract02,
			"tenant_party_id": Lead12, "owner_id": Lead08, "property_id": Prop08,
			"type": "MAINTENANCE", "description": "Reparo hidráulico - Banheiro",
			"reference_month": "2026-03", "amount": 350.0, "late_fee": 0, "interest": 0, "discount": 0, "total_amount": 350.0,
			"due_date": t(2026, 3, 25), "status": "PENDING",
			"created_at": t(2026, 3, 15), "updated_at": now,
		},
	}
	insertMany(ctx, db, "charges", charges)

	// Commissions
	commissions := []interface{}{
		// Commission for Deal 4 (converted rent)
		bson.M{
			"_id": "comm-mock-001", "deal_id": Deal04, "broker_id": Broker02,
			"amount": 3200.0, "currency": "BRL", "status": "paid",
			"paid_at": tp(2025, 11, 5), "tenant_id": TenantID,
			"created_at": t(2025, 10, 20), "updated_at": now,
		},
		// Commission for Deal 5 (converted sale) - Broker03
		bson.M{
			"_id": "comm-mock-002", "deal_id": Deal05, "broker_id": Broker03,
			"amount": 23400.0, "currency": "BRL", "status": "paid",
			"paid_at": tp(2025, 10, 10), "tenant_id": TenantID,
			"created_at": t(2025, 9, 20), "updated_at": now,
		},
		// Commission for Deal 5 - Broker01
		bson.M{
			"_id": "comm-mock-003", "deal_id": Deal05, "broker_id": Broker01,
			"amount": 15600.0, "currency": "BRL", "status": "paid",
			"paid_at": tp(2025, 10, 10), "tenant_id": TenantID,
			"created_at": t(2025, 9, 20), "updated_at": now,
		},
	}
	insertMany(ctx, db, "commissions", commissions)

	// Transactions
	transactions := []interface{}{
		bson.M{
			"_id": "tx-mock-001", "contract_id": Contract01, "type": "credit",
			"description": "Recebimento aluguel Fev/2026 - Studio Pinheiros",
			"value": 3500.0, "date": t(2026, 2, 4), "status": "completed",
			"payment_method": "pix", "category": "rent", "month": "2026-02",
			"gross_value": floatp(3500.0), "admin_fee": floatp(350.0),
			"tenant_id": TenantID, "created_at": t(2026, 2, 4), "updated_at": now,
		},
		bson.M{
			"_id": "tx-mock-002", "contract_id": Contract01, "type": "credit",
			"description": "Recebimento aluguel Mar/2026 - Studio Pinheiros",
			"value": 3500.0, "date": t(2026, 3, 5), "status": "completed",
			"payment_method": "pix", "category": "rent", "month": "2026-03",
			"gross_value": floatp(3500.0), "admin_fee": floatp(350.0),
			"tenant_id": TenantID, "created_at": t(2026, 3, 5), "updated_at": now,
		},
		bson.M{
			"_id": "tx-mock-003", "contract_id": Contract02, "type": "credit",
			"description": "Recebimento aluguel Jan/2026 - Apto Batel",
			"value": 3200.0, "date": t(2026, 1, 22), "status": "completed",
			"payment_method": "boleto", "category": "rent", "month": "2026-01",
			"gross_value": floatp(3200.0), "admin_fee": floatp(320.0),
			"tenant_id": TenantID, "created_at": t(2026, 1, 22), "updated_at": now,
		},
		bson.M{
			"_id": "tx-mock-004", "contract_id": Contract02, "type": "credit",
			"description": "Recebimento aluguel Fev/2026 - Apto Batel",
			"value": 3200.0, "date": t(2026, 2, 20), "status": "completed",
			"payment_method": "pix", "category": "rent", "month": "2026-02",
			"gross_value": floatp(3200.0), "admin_fee": floatp(320.0),
			"tenant_id": TenantID, "created_at": t(2026, 2, 20), "updated_at": now,
		},
		bson.M{
			"_id": "tx-mock-005", "contract_id": Contract02, "type": "debit",
			"description": "Repasse ao proprietário Fev/2026 - Apto Batel",
			"value": 2880.0, "date": t(2026, 2, 25), "status": "completed",
			"payment_method": "pix", "category": "owner_transfer", "month": "2026-02",
			"tenant_id": TenantID, "created_at": t(2026, 2, 25), "updated_at": now,
		},
	}
	insertMany(ctx, db, "transactions", transactions)

	// Owner transfers
	transfers := []interface{}{
		bson.M{
			"_id": "ot-mock-001", "tenant_id": TenantID, "contract_id": Contract01,
			"owner_id": Lead03, "amount": 3150.0, "month": "2026-02",
			"status": "completed", "paid_at": tp(2026, 2, 10),
			"description": "Repasse aluguel Fev/2026 - Studio Pinheiros (líquido)",
			"created_at": t(2026, 2, 10), "updated_at": now,
		},
		bson.M{
			"_id": "ot-mock-002", "tenant_id": TenantID, "contract_id": Contract02,
			"owner_id": Lead08, "amount": 2880.0, "month": "2026-02",
			"status": "completed", "paid_at": tp(2026, 2, 25),
			"description": "Repasse aluguel Fev/2026 - Apto Batel (líquido)",
			"created_at": t(2026, 2, 25), "updated_at": now,
		},
	}
	insertMany(ctx, db, "owner_transfers", transfers)

	// Collections (Inadimplência)
	collections := []interface{}{
		bson.M{
			"_id":          "col-mock-001",
			"tenant_id":    TenantID,
			"contract_id":  Contract02,
			"debtor_id":    Lead12,
			"debtor_name":  "Beatriz Nascimento",
			"total_debt":   3296.0,
			"days_overdue": 9,
			"charge_ids":   []string{"chg-mock-011"},
			"status":       "ACTIVE",
			"actions": []bson.M{
				{
					"date":        t(2026, 3, 21),
					"type":        "email",
					"description": "Email automático de lembrete de vencimento enviado.",
					"user_id":     "system",
				},
				{
					"date":        t(2026, 3, 25),
					"type":        "whatsapp",
					"description": "Contato via WhatsApp. Inquilina informou que pagará até o dia 30/03.",
					"user_id":     AccountAdmin,
				},
			},
			"created_at": t(2026, 3, 21),
			"updated_at": t(2026, 3, 25),
		},
	}
	insertMany(ctx, db, "collections", collections)
}
