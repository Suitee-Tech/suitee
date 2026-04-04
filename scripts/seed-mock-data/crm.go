package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedCRM(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-crm...")

	now := time.Now()

	leads := []interface{}{
		// Owners (referenced by properties)
		bson.M{
			"_id": Lead01, "display_id": "LEAD-001", "name": "Roberto Mendes", "email": "roberto.mendes@email.com",
			"avatar": "https://i.pravatar.cc/150?u=roberto.mendes@email.com",
			"phone": "(11) 98765-0001", "source": "MANUAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"created_at": t(2024, 6, 1), "updated_at": now,
		},
		bson.M{
			"_id": Lead02, "display_id": "LEAD-002", "name": "Fernanda Almeida", "email": "fernanda.almeida@email.com",
			"avatar": "https://i.pravatar.cc/150?u=fernanda.almeida@email.com",
			"phone": "(11) 98765-0002", "source": "REFERRAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker02, "tenant_id": TenantID,
			"created_at": t(2024, 7, 15), "updated_at": now,
		},
		bson.M{
			"_id": Lead03, "display_id": "LEAD-003", "name": "Marcos Ferreira", "email": "marcos.ferreira@email.com",
			"avatar": "https://i.pravatar.cc/150?u=marcos.ferreira@email.com",
			"phone": "(11) 98765-0003", "source": "MANUAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"created_at": t(2024, 8, 1), "updated_at": now,
		},
		bson.M{
			"_id": Lead04, "display_id": "LEAD-004", "name": "Juliana Pereira", "email": "juliana.pereira@email.com",
			"avatar": "https://i.pravatar.cc/150?u=juliana.pereira@email.com",
			"phone": "(11) 98765-0004", "source": "REFERRAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker03, "tenant_id": TenantID,
			"created_at": t(2024, 5, 10), "updated_at": now,
		},
		// Buyer/tenant leads
		bson.M{
			"_id": Lead05, "display_id": "LEAD-005", "name": "Lucas Ribeiro", "email": "lucas.ribeiro@email.com",
			"avatar": "https://i.pravatar.cc/150?u=lucas.ribeiro@email.com",
			"phone": "(11) 97654-0005", "source": "WEBSITE", "status": "QUALIFIED",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"property_interest": bson.M{
				"type": "apartment", "preferred_location": "Jardins, São Paulo",
				"price_range": bson.M{"min": 1500000, "max": 2000000},
				"features": bson.M{"bedrooms": 3, "bathrooms": 2, "parking": 2},
				"notes": "Procura apartamento com varanda gourmet",
			},
			"property_ids": []string{Prop01},
			"created_at": t(2025, 10, 20), "updated_at": now,
		},
		bson.M{
			"_id": Lead06, "display_id": "LEAD-006", "name": "Camila Rodrigues", "email": "camila.rodrigues@email.com",
			"avatar": "https://i.pravatar.cc/150?u=camila.rodrigues@email.com",
			"phone": "(21) 97654-0006", "source": "SOCIAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"created_at": t(2024, 3, 5), "updated_at": now,
		},
		bson.M{
			"_id": Lead07, "display_id": "LEAD-007", "name": "André Martins", "email": "andre.martins@email.com",
			"avatar": "https://i.pravatar.cc/150?u=andre.martins@email.com",
			"phone": "(11) 97654-0007", "source": "MANUAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker03, "tenant_id": TenantID,
			"created_at": t(2024, 4, 12), "updated_at": now,
		},
		bson.M{
			"_id": Lead08, "display_id": "LEAD-008", "name": "Patrícia Lima", "email": "patricia.lima@email.com",
			"avatar": "https://i.pravatar.cc/150?u=patricia.lima@email.com",
			"phone": "(41) 97654-0008", "source": "REFERRAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker02, "tenant_id": TenantID,
			"created_at": t(2024, 9, 1), "updated_at": now,
		},
		bson.M{
			"_id": Lead09, "display_id": "LEAD-009", "name": "Ricardo Souza", "email": "ricardo.souza@email.com",
			"avatar": "https://i.pravatar.cc/150?u=ricardo.souza@email.com",
			"phone": "(11) 97654-0009", "source": "MANUAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"created_at": t(2024, 1, 20), "updated_at": now,
		},
		bson.M{
			"_id": Lead10, "display_id": "LEAD-010", "name": "Tatiana Gomes", "email": "tatiana.gomes@email.com",
			"avatar": "https://i.pravatar.cc/150?u=tatiana.gomes@email.com",
			"phone": "(11) 97654-0010", "source": "MANUAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"created_at": t(2024, 1, 20), "updated_at": now,
		},
		bson.M{
			"_id": Lead11, "display_id": "LEAD-011", "name": "Felipe Cardoso", "email": "felipe.cardoso@email.com",
			"avatar": "https://i.pravatar.cc/150?u=felipe.cardoso@email.com",
			"phone": "(11) 97654-0011", "source": "REFERRAL", "status": "CONVERTED",
			"is_client": true, "role": "owner",
			"assigned_broker_id": Broker03, "tenant_id": TenantID,
			"created_at": t(2024, 7, 1), "updated_at": now,
		},
		// New/active leads (not yet converted)
		bson.M{
			"_id": Lead12, "display_id": "LEAD-012", "name": "Beatriz Nascimento", "email": "beatriz.nascimento@email.com",
			"avatar": "https://i.pravatar.cc/150?u=beatriz.nascimento@email.com",
			"phone": "(11) 96543-0012", "source": "WEBSITE", "status": "NEW",
			"assigned_broker_id": Broker02, "tenant_id": TenantID,
			"property_interest": bson.M{
				"type": "house", "preferred_location": "Vila Madalena, São Paulo",
				"price_range": bson.M{"min": 2000000, "max": 3000000},
				"features": bson.M{"bedrooms": 4, "bathrooms": 3},
				"notes": "Família com 2 filhos, precisa de quintal",
			},
			"created_at": t(2026, 3, 25), "updated_at": now,
		},
		bson.M{
			"_id": Lead13, "display_id": "LEAD-013", "name": "Gustavo Teixeira", "email": "gustavo.teixeira@email.com",
			"avatar": "https://i.pravatar.cc/150?u=gustavo.teixeira@email.com",
			"phone": "(11) 96543-0013", "source": "SOCIAL", "status": "CONTACTED",
			"assigned_broker_id": Broker01, "tenant_id": TenantID,
			"property_interest": bson.M{
				"type": "apartment", "preferred_location": "Pinheiros, São Paulo",
				"price_range": bson.M{"min": 3000, "max": 5000},
				"notes": "Busca aluguel de studio ou 1 quarto",
			},
			"created_at": t(2026, 3, 20), "updated_at": now,
			"history": []bson.M{
				{"_id": "hist-013-1", "lead_id": Lead13, "action": "status_change", "timestamp": t(2026, 3, 22), "previous_status": "NEW", "new_status": "CONTACTED", "details": "Primeiro contato por WhatsApp", "user_id": AccountBroker1},
			},
		},
		bson.M{
			"_id": Lead14, "display_id": "LEAD-014", "name": "Isabela Moreira", "email": "isabela.moreira@email.com",
			"avatar": "https://i.pravatar.cc/150?u=isabela.moreira@email.com",
			"phone": "(21) 96543-0014", "source": "ZAP_IMOVEIS", "status": "PROPOSAL",
			"assigned_broker_id": Broker03, "tenant_id": TenantID,
			"property_interest": bson.M{
				"type": "apartment", "preferred_location": "Copacabana, Rio de Janeiro",
				"price_range": bson.M{"min": 4000, "max": 6000},
				"features": bson.M{"bedrooms": 2},
				"notes": "Interessada no apto da Av. Atlântica",
			},
			"property_ids": []string{Prop06},
			"created_at": t(2026, 3, 10), "updated_at": now,
			"history": []bson.M{
				{"_id": "hist-014-1", "lead_id": Lead14, "action": "status_change", "timestamp": t(2026, 3, 12), "previous_status": "NEW", "new_status": "CONTACTED", "details": "Lead recebido do ZAP Imóveis", "user_id": AccountBroker3},
				{"_id": "hist-014-2", "lead_id": Lead14, "action": "status_change", "timestamp": t(2026, 3, 18), "previous_status": "CONTACTED", "new_status": "QUALIFIED", "details": "Visita agendada", "user_id": AccountBroker3},
				{"_id": "hist-014-3", "lead_id": Lead14, "action": "status_change", "timestamp": t(2026, 3, 22), "previous_status": "QUALIFIED", "new_status": "PROPOSAL", "details": "Proposta enviada R$ 5.200/mês", "user_id": AccountBroker3},
			},
		},
		bson.M{
			"_id": Lead15, "display_id": "LEAD-015", "name": "Thiago Barbosa", "email": "thiago.barbosa@email.com",
			"avatar": "https://i.pravatar.cc/150?u=thiago.barbosa@email.com",
			"phone": "(11) 96543-0015", "source": "CAMPAIGN", "status": "NEGOTIATION",
			"assigned_broker_id": Broker02, "tenant_id": TenantID,
			"property_interest": bson.M{
				"type": "land", "preferred_location": "Alphaville, Barueri",
				"price_range": bson.M{"min": 700000, "max": 1000000},
				"notes": "Quer construir casa própria",
			},
			"property_ids": []string{Prop07},
			"created_at": t(2026, 2, 15), "updated_at": now,
			"history": []bson.M{
				{"_id": "hist-015-1", "lead_id": Lead15, "action": "status_change", "timestamp": t(2026, 2, 18), "previous_status": "NEW", "new_status": "CONTACTED", "user_id": AccountBroker2},
				{"_id": "hist-015-2", "lead_id": Lead15, "action": "status_change", "timestamp": t(2026, 2, 25), "previous_status": "CONTACTED", "new_status": "QUALIFIED", "user_id": AccountBroker2},
				{"_id": "hist-015-3", "lead_id": Lead15, "action": "status_change", "timestamp": t(2026, 3, 5), "previous_status": "QUALIFIED", "new_status": "NEGOTIATION", "details": "Negociação de preço em andamento", "user_id": AccountBroker2},
			},
		},
	}
	insertMany(ctx, db, "leads", leads)

	// Brokers
	brokers := []interface{}{
		bson.M{
			"_id": Broker01, "name": "Ana Oliveira", "role": "broker",
			"avatar": "https://i.pravatar.cc/150?u=ana@mock.toca.dev",
			"email": "ana@mock.toca.dev", "active": true, "tenant_id": TenantID,
			"created_at": t(2024, 1, 1), "updated_at": now,
		},
		bson.M{
			"_id": Broker02, "name": "Pedro Santos", "role": "broker",
			"avatar": "https://i.pravatar.cc/150?u=pedro@mock.toca.dev",
			"email": "pedro@mock.toca.dev", "active": true, "tenant_id": TenantID,
			"created_at": t(2024, 1, 1), "updated_at": now,
		},
		bson.M{
			"_id": Broker03, "name": "Mariana Costa", "role": "broker",
			"avatar": "https://i.pravatar.cc/150?u=mariana@mock.toca.dev",
			"email": "mariana@mock.toca.dev", "active": true, "tenant_id": TenantID,
			"created_at": t(2024, 1, 1), "updated_at": now,
		},
	}
	insertMany(ctx, db, "brokers", brokers)

	// Roulette config
	roulette := []interface{}{
		bson.M{
			"_id":            "roulette-mock-001",
			"tenant_id":      TenantID,
			"enabled":        true,
			"active_brokers": []string{Broker01, Broker02, Broker03},
			"last_index":     -1,
			"dist_method":    "sequential",
			// Exemplo de esteira por status (opcional). Se remover, cai no fallback active_brokers.
			"stage_broker_pools": bson.M{
				"NEW":       []string{Broker01, Broker02, Broker03},
				"QUALIFIED": []string{Broker02, Broker03},
			},
			"stage_last_index": bson.M{},
			"updated_at":       now,
		},
	}
	insertMany(ctx, db, "roulette_configs", roulette)
}

func seedLeadHistory(leadID, action string, ts time.Time, prevStatus, newStatus, details, userID string) bson.M {
	return bson.M{
		"lead_id":         leadID,
		"action":          action,
		"timestamp":       ts,
		"previous_status": prevStatus,
		"new_status":      newStatus,
		"details":         details,
		"user_id":         userID,
	}
}
