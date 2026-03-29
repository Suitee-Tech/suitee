package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedDeal(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-deal...")

	now := time.Now()

	deals := []interface{}{
		// Deal 1: Venda do apto Jardins - em negociação
		bson.M{
			"_id": Deal01, "display_id": "DEAL-001", "type": "SALE", "status": "NEGOTIATION",
			"property_id": Prop01, "owner_id": Lead01, "customer_id": Lead05, "lead_id": Lead05,
			"broker_id": Broker01, "value": 1850000.0, "commission": 111000.0,
			"tenant_id": TenantID, "created_at": t(2025, 11, 5), "updated_at": now,
			"broker_participations": []bson.M{
				{"broker_id": Broker01, "role": "captador", "commission": 66600.0, "percentage": 60},
				{"broker_id": Broker02, "role": "visitador", "commission": 44400.0, "percentage": 40},
			},
			"proposals": []bson.M{
				{"_id": "prop-001-1", "value": 1700000.0, "payment_method": "financiamento", "installments": 360, "down_payment": 370000.0, "status": "rejected", "created_at": t(2025, 11, 10), "created_by": Lead05, "notes": "Primeira proposta"},
				{"_id": "prop-001-2", "value": 1800000.0, "payment_method": "financiamento", "installments": 360, "down_payment": 400000.0, "status": "pending", "created_at": t(2025, 11, 20), "created_by": Lead05, "notes": "Contraproposta"},
			},
			"history": []bson.M{
				{"_id": "hist-d01-1", "deal_id": Deal01, "status": "NEGOTIATION", "timestamp": t(2025, 11, 5), "user_id": AccountBroker1, "notes": "Deal criado após visita"},
			},
			"checklist": []bson.M{
				{"_id": "ck-d01-1", "name": "RG/CPF do comprador", "category": "pessoal", "status": "approved", "required": true},
				{"_id": "ck-d01-2", "name": "Comprovante de renda", "category": "financeiro", "status": "pending", "required": true},
				{"_id": "ck-d01-3", "name": "Matrícula do imóvel", "category": "imovel", "status": "approved", "required": true},
			},
		},
		// Deal 2: Venda casa Vila Madalena - proposta aceita
		bson.M{
			"_id": Deal02, "display_id": "DEAL-002", "type": "SALE", "status": "PROPOSAL",
			"property_id": Prop02, "owner_id": Lead02, "customer_id": Lead15, "lead_id": Lead15,
			"broker_id": Broker02, "value": 2350000.0, "commission": 141000.0,
			"tenant_id": TenantID, "created_at": t(2026, 3, 8), "updated_at": now,
			"broker_participations": []bson.M{
				{"broker_id": Broker02, "role": "captador", "commission": 141000.0, "percentage": 100},
			},
			"proposals": []bson.M{
				{"_id": "prop-002-1", "value": 2200000.0, "payment_method": "à vista", "status": "rejected", "created_at": t(2026, 3, 10), "created_by": Lead15},
				{"_id": "prop-002-2", "value": 2350000.0, "payment_method": "financiamento", "installments": 240, "down_payment": 700000.0, "status": "accepted", "created_at": t(2026, 3, 15), "created_by": Lead15},
			},
			"history": []bson.M{
				{"_id": "hist-d02-1", "deal_id": Deal02, "status": "NEGOTIATION", "timestamp": t(2026, 3, 8), "user_id": AccountBroker2},
				{"_id": "hist-d02-2", "deal_id": Deal02, "status": "PROPOSAL", "timestamp": t(2026, 3, 15), "user_id": AccountBroker2, "notes": "Proposta de R$ 2.350.000 aceita"},
			},
		},
		// Deal 3: Aluguel studio Pinheiros - em contrato
		bson.M{
			"_id": Deal03, "display_id": "DEAL-003", "type": "RENT", "status": "CONTRACT",
			"property_id": Prop03, "owner_id": Lead03, "customer_id": Lead13, "lead_id": Lead13,
			"broker_id": Broker01, "value": 3500.0, "commission": 3500.0,
			"tenant_id": TenantID, "created_at": t(2026, 1, 10), "updated_at": now,
			"broker_participations": []bson.M{
				{"broker_id": Broker01, "role": "captador", "commission": 3500.0, "percentage": 100},
			},
			"proposals": []bson.M{
				{"_id": "prop-003-1", "value": 3500.0, "payment_method": "mensal", "status": "accepted", "created_at": t(2026, 1, 15), "created_by": Lead13},
			},
			"due_diligence": bson.M{
				"score_serasa": 780, "cnd_status": "clear", "legal_opinion": "Aprovado sem ressalvas", "status": "approved", "updated_at": t(2026, 1, 25),
			},
			"signers": []bson.M{
				{"_id": "signer-d03-1", "name": "Marcos Ferreira", "email": "marcos.ferreira@email.com", "role": "owner", "status": "signed", "signed_at": tp(2026, 2, 1)},
				{"_id": "signer-d03-2", "name": "Gustavo Teixeira", "email": "gustavo.teixeira@email.com", "role": "tenant", "status": "signed", "signed_at": tp(2026, 2, 1)},
			},
			"history": []bson.M{
				{"_id": "hist-d03-1", "deal_id": Deal03, "status": "NEGOTIATION", "timestamp": t(2026, 1, 10), "user_id": AccountBroker1},
				{"_id": "hist-d03-2", "deal_id": Deal03, "status": "PROPOSAL", "timestamp": t(2026, 1, 15), "user_id": AccountBroker1},
				{"_id": "hist-d03-3", "deal_id": Deal03, "status": "ANALYSIS", "timestamp": t(2026, 1, 20), "user_id": AccountBroker1},
				{"_id": "hist-d03-4", "deal_id": Deal03, "status": "CONTRACT", "timestamp": t(2026, 2, 1), "user_id": AccountBroker1},
			},
		},
		// Deal 4: Aluguel apto Batel - convertido
		bson.M{
			"_id": Deal04, "display_id": "DEAL-004", "type": "RENT", "status": "CONVERTED",
			"property_id": Prop08, "owner_id": Lead08, "customer_id": Lead12, "lead_id": Lead12,
			"broker_id": Broker02, "value": 3200.0, "commission": 3200.0,
			"tenant_id": TenantID, "created_at": t(2025, 10, 1), "updated_at": now,
			"broker_participations": []bson.M{
				{"broker_id": Broker02, "role": "captador", "commission": 3200.0, "percentage": 100},
			},
			"history": []bson.M{
				{"_id": "hist-d04-1", "deal_id": Deal04, "status": "NEGOTIATION", "timestamp": t(2025, 10, 1), "user_id": AccountBroker2},
				{"_id": "hist-d04-2", "deal_id": Deal04, "status": "CONVERTED", "timestamp": t(2025, 10, 20), "user_id": AccountBroker2},
			},
		},
		// Deal 5: Venda apto Moema - convertido
		bson.M{
			"_id": Deal05, "display_id": "DEAL-005", "type": "SALE", "status": "CONVERTED",
			"property_id": Prop10, "owner_id": Lead11, "customer_id": Lead14, "lead_id": Lead14,
			"broker_id": Broker03, "value": 650000.0, "commission": 39000.0,
			"tenant_id": TenantID, "created_at": t(2025, 8, 1), "updated_at": now,
			"broker_participations": []bson.M{
				{"broker_id": Broker03, "role": "captador", "commission": 23400.0, "percentage": 60},
				{"broker_id": Broker01, "role": "fechamento", "commission": 15600.0, "percentage": 40},
			},
			"history": []bson.M{
				{"_id": "hist-d05-1", "deal_id": Deal05, "status": "NEGOTIATION", "timestamp": t(2025, 8, 1), "user_id": AccountBroker3},
				{"_id": "hist-d05-2", "deal_id": Deal05, "status": "PROPOSAL", "timestamp": t(2025, 8, 15), "user_id": AccountBroker3},
				{"_id": "hist-d05-3", "deal_id": Deal05, "status": "CONTRACT", "timestamp": t(2025, 9, 1), "user_id": AccountBroker3},
				{"_id": "hist-d05-4", "deal_id": Deal05, "status": "CONVERTED", "timestamp": t(2025, 9, 20), "user_id": AccountBroker3},
			},
		},
	}
	insertMany(ctx, db, "deals", deals)

	// Contracts
	endDate := t(2027, 2, 1)
	contracts := []interface{}{
		// Contract for Deal 3 (rent - studio Pinheiros)
		bson.M{
			"_id": Contract01, "display_id": "CTR-001", "deal_id": Deal03,
			"status": "ACTIVE", "type": "locacao",
			"property_id": Prop03, "property_title": "Studio Pinheiros - Mobiliado",
			"client": "Gustavo Teixeira", "value": 3500.0,
			"commission_pct": 100.0, "adjust_index": "IGPM", "auto_adjust": true,
			"next_adjustment": "2027-02-01",
			"start_date": t(2026, 2, 1), "end_date": &endDate,
			"signatories": []bson.M{
				{"_id": "sig-c01-1", "name": "Marcos Ferreira", "email": "marcos.ferreira@email.com", "role": "proprietario", "signed_at": tp(2026, 2, 1)},
				{"_id": "sig-c01-2", "name": "Gustavo Teixeira", "email": "gustavo.teixeira@email.com", "role": "inquilino", "signed_at": tp(2026, 2, 1)},
			},
			"tenant_id": TenantID, "created_at": t(2026, 2, 1), "updated_at": now,
		},
		// Contract for Deal 4 (rent - Batel)
		bson.M{
			"_id": Contract02, "display_id": "CTR-002", "deal_id": Deal04,
			"status": "ACTIVE", "type": "locacao",
			"property_id": Prop08, "property_title": "Apartamento Batel - Curitiba",
			"client": "Beatriz Nascimento", "value": 3200.0,
			"commission_pct": 100.0, "adjust_index": "IGPM", "auto_adjust": true,
			"next_adjustment": "2026-10-20",
			"start_date": t(2025, 10, 20), "end_date": tp(2026, 10, 20),
			"signatories": []bson.M{
				{"_id": "sig-c02-1", "name": "Patrícia Lima", "email": "patricia.lima@email.com", "role": "proprietario", "signed_at": tp(2025, 10, 20)},
				{"_id": "sig-c02-2", "name": "Beatriz Nascimento", "email": "beatriz.nascimento@email.com", "role": "inquilino", "signed_at": tp(2025, 10, 20)},
			},
			"tenant_id": TenantID, "created_at": t(2025, 10, 20), "updated_at": now,
		},
		// Contract for Deal 5 (sale - Moema)
		bson.M{
			"_id": Contract03, "display_id": "CTR-003", "deal_id": Deal05,
			"status": "EXPIRED", "type": "venda",
			"property_id": Prop10, "property_title": "Apartamento Moema - Compacto",
			"client": "Isabela Moreira", "value": 650000.0,
			"commission_pct": 6.0,
			"start_date": t(2025, 9, 20),
			"signatories": []bson.M{
				{"_id": "sig-c03-1", "name": "Felipe Cardoso", "email": "felipe.cardoso@email.com", "role": "vendedor", "signed_at": tp(2025, 9, 20)},
				{"_id": "sig-c03-2", "name": "Isabela Moreira", "email": "isabela.moreira@email.com", "role": "comprador", "signed_at": tp(2025, 9, 20)},
			},
			"tenant_id": TenantID, "created_at": t(2025, 9, 20), "updated_at": now,
		},
	}
	insertMany(ctx, db, "contracts", contracts)

	// Contract templates
	templates := []interface{}{
		bson.M{
			"_id":       "tpl-mock-001",
			"tenant_id": TenantID,
			"name":      "Contrato de Locação Residencial",
			"type":      "rent",
			"content":   "CONTRATO DE LOCAÇÃO RESIDENCIAL\n\nPelo presente instrumento particular, as partes abaixo qualificadas...\n\n{{owner_name}}, inscrito no CPF sob nº {{owner_cpf}}, doravante denominado LOCADOR...\n\n{{tenant_name}}, inscrito no CPF sob nº {{tenant_cpf}}, doravante denominado LOCATÁRIO...\n\nCláusula 1ª - Do Objeto: O imóvel situado em {{property_address}}...\nCláusula 2ª - Do Prazo: {{start_date}} a {{end_date}}...\nCláusula 3ª - Do Valor: R$ {{rent_value}} mensais...",
			"created_at": now,
			"updated_at": now,
		},
		bson.M{
			"_id":       "tpl-mock-002",
			"tenant_id": TenantID,
			"name":      "Contrato de Compra e Venda",
			"type":      "sale",
			"content":   "CONTRATO PARTICULAR DE COMPRA E VENDA DE IMÓVEL\n\nPelo presente instrumento particular...\n\nVENDEDOR: {{seller_name}}, CPF {{seller_cpf}}...\nCOMPRADOR: {{buyer_name}}, CPF {{buyer_cpf}}...\n\nCláusula 1ª - Do Objeto: {{property_address}}...\nCláusula 2ª - Do Preço: R$ {{sale_value}}...\nCláusula 3ª - Da Forma de Pagamento: {{payment_method}}...",
			"created_at": now,
			"updated_at": now,
		},
	}
	insertMany(ctx, db, "contract_templates", templates)

	// Documents
	documents := []interface{}{
		bson.M{
			"_id":         "doc-mock-001",
			"tenant_id":   TenantID,
			"name":        "Matrícula Atualizada - Apto Jardins.pdf",
			"file_url":    "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
			"file_type":   "application/pdf",
			"file_size":   1048576, // 1MB
			"category":    "juridico",
			"status":      "assinado",
			"entity_id":   Prop01,
			"entity_type": "property",
			"source":      "manual",
			"uploaded_by": AccountBroker1,
			"upload_date": t(2025, 11, 1),
			"version":     1,
			"tags":        []string{"matrícula", "jardins", "venda"},
			"created_at":  t(2025, 11, 1),
			"updated_at":  t(2025, 11, 1),
		},
		bson.M{
			"_id":         "doc-mock-002",
			"tenant_id":   TenantID,
			"name":        "RG_Comprador_Deal01.jpg",
			"file_url":    "https://via.placeholder.com/800x600.png?text=RG+Comprador",
			"file_type":   "image/jpeg",
			"file_size":   512000, // 500KB
			"category":    "identidade",
			"status":      "pendente",
			"entity_id":   Deal01,
			"entity_type": "deal",
			"source":      "toca-deal",
			"uploaded_by": AccountBroker1,
			"upload_date": t(2025, 11, 12),
			"version":     1,
			"tags":        []string{"rg", "documento pessoal"},
			"created_at":  t(2025, 11, 12),
			"updated_at":  t(2025, 11, 12),
		},
		bson.M{
			"_id":         "doc-mock-003",
			"tenant_id":   TenantID,
			"name":        "Contrato_Locacao_Assinado_Pinheiros.pdf",
			"file_url":    "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
			"file_type":   "application/pdf",
			"file_size":   2097152, // 2MB
			"category":    "contrato",
			"status":      "assinado",
			"entity_id":   Contract01,
			"entity_type": "contract",
			"contract_id": Contract01,
			"source":      "toca-deal",
			"uploaded_by": AccountBroker1,
			"upload_date": t(2026, 2, 1),
			"version":     1,
			"tags":        []string{"contrato", "locação", "assinado"},
			"created_at":  t(2026, 2, 1),
			"updated_at":  t(2026, 2, 1),
		},
		bson.M{
			"_id":         "doc-mock-004",
			"tenant_id":   TenantID,
			"name":        "Comprovante_Pagamento_Fev2026.pdf",
			"file_url":    "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
			"file_type":   "application/pdf",
			"file_size":   256000, // 250KB
			"category":    "financeiro",
			"status":      "assinado",
			"entity_id":   Contract01,
			"entity_type": "contract",
			"contract_id": Contract01,
			"source":      "toca-financial",
			"uploaded_by": AccountAdmin,
			"upload_date": t(2026, 2, 5),
			"version":     1,
			"tags":        []string{"comprovante", "pagamento"},
			"created_at":  t(2026, 2, 5),
			"updated_at":  t(2026, 2, 5),
		},
		bson.M{
			"_id":         "doc-mock-005",
			"tenant_id":   TenantID,
			"name":        "Laudo_Vistoria_Entrada_Batel.pdf",
			"file_url":    "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
			"file_type":   "application/pdf",
			"file_size":   5242880, // 5MB
			"category":    "vistoria",
			"status":      "pendente_assinatura",
			"entity_id":   Contract02,
			"entity_type": "contract",
			"contract_id": Contract02,
			"source":      "toca-ops",
			"uploaded_by": AccountBroker2,
			"upload_date": t(2025, 10, 18),
			"version":     1,
			"tags":        []string{"vistoria", "entrada"},
			"created_at":  t(2025, 10, 18),
			"updated_at":  t(2025, 10, 18),
		},
	}
	insertMany(ctx, db, "documents", documents)
}
