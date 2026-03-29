package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedOps(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-ops...")

	now := time.Now()

	tickets := []interface{}{
		bson.M{
			"_id": Ticket01, "tenant_id": TenantID,
			"type": "corretiva", "category": "hidráulica",
			"property_id": Prop08, "contract_id": Contract02,
			"property_title": "Apartamento Batel - Curitiba",
			"requester": "Beatriz Nascimento", "profile": "tenant",
			"status": "Em Andamento", "priority": "Alta",
			"description": "Vazamento no registro do banheiro social. Água pingando constantemente.",
			"assigned_to": "Encanador José - (41) 98888-0001",
			"estimated_cost": 350.0, "actual_cost": 0,
			"created_at": t(2026, 3, 15), "updated_at": now,
		},
		bson.M{
			"_id": Ticket02, "tenant_id": TenantID,
			"type": "preventiva", "category": "elétrica",
			"property_id": Prop03, "contract_id": Contract01,
			"property_title": "Studio Pinheiros - Mobiliado",
			"requester": "Gustavo Teixeira", "profile": "tenant",
			"status": "Em Análise", "priority": "Media",
			"description": "Disjuntor da cozinha desarmando frequentemente ao ligar micro-ondas e air fryer ao mesmo tempo.",
			"assigned_to": "",
			"estimated_cost": 0, "actual_cost": 0,
			"created_at": t(2026, 3, 28), "updated_at": now,
		},
		bson.M{
			"_id": Ticket03, "tenant_id": TenantID,
			"type": "corretiva", "category": "pintura",
			"property_id": Prop06, "contract_id": "",
			"property_title": "Apartamento Copacabana - Vista Mar",
			"requester": "Camila Rodrigues", "profile": "owner",
			"status": "Concluído", "priority": "Baixa",
			"description": "Pintura descascando na varanda devido à maresia.",
			"assigned_to": "Pinturas Silva - (21) 97777-0001",
			"estimated_cost": 800.0, "actual_cost": 750.0,
			"completed_at": tp(2026, 3, 10),
			"created_at": t(2026, 2, 20), "updated_at": now,
		},
		bson.M{
			"_id": Ticket04, "tenant_id": TenantID,
			"type": "corretiva", "category": "hidráulica",
			"property_id": Prop01, "contract_id": "",
			"property_title": "Apartamento Jardins - 3 Quartos",
			"requester": "Roberto Mendes", "profile": "owner",
			"status": "Cancelado", "priority": "Media",
			"description": "Torneira da cozinha gotejando. Proprietário resolveu por conta própria.",
			"assigned_to": "",
			"estimated_cost": 200.0, "actual_cost": 0,
			"created_at": t(2026, 3, 1), "updated_at": now,
		},
		bson.M{
			"_id": Ticket05, "tenant_id": TenantID,
			"type": "preventiva", "category": "ar condicionado",
			"property_id": Prop05, "contract_id": "",
			"property_title": "Sala Comercial Faria Lima",
			"requester": "Toca Imobiliária", "profile": "admin",
			"status": "Em Análise", "priority": "Baixa",
			"description": "Manutenção preventiva dos 2 splits da sala comercial. Última manutenção há 6 meses.",
			"assigned_to": "",
			"estimated_cost": 400.0, "actual_cost": 0,
			"created_at": t(2026, 3, 25), "updated_at": now,
		},
	}
	insertMany(ctx, db, "maintenance_tickets", tickets)

	// Keys
	keys := []interface{}{
		bson.M{
			"_id": Key01, "tenant_id": TenantID, "property_id": Prop01,
			"code": "CH-001", "location": "Cofre escritório - Gaveta A",
			"status": "available", "notes": "2 cópias - porta principal e social",
			"created_at": t(2025, 1, 10), "updated_at": now,
		},
		bson.M{
			"_id": Key02, "tenant_id": TenantID, "property_id": Prop02,
			"code": "CH-002", "location": "Cofre escritório - Gaveta A",
			"status": "checked_out", "checked_out_by": "Ana Oliveira",
			"checked_out_at": tp(2026, 3, 28), "notes": "Retirada para visita com cliente",
			"created_at": t(2025, 2, 5), "updated_at": now,
		},
		bson.M{
			"_id": Key03, "tenant_id": TenantID, "property_id": Prop05,
			"code": "CH-003", "location": "Cofre escritório - Gaveta B",
			"status": "available", "notes": "Cartão de acesso do prédio + chave da sala",
			"created_at": t(2025, 5, 1), "updated_at": now,
		},
		bson.M{
			"_id": Key04, "tenant_id": TenantID, "property_id": Prop06,
			"code": "CH-004", "location": "Cofre escritório - Gaveta B",
			"status": "available", "notes": "Chave com tag do condomínio",
			"created_at": t(2025, 3, 5), "updated_at": now,
		},
		bson.M{
			"_id": Key05, "tenant_id": TenantID, "property_id": Prop09,
			"code": "CH-005", "location": "Cofre escritório - Gaveta C",
			"status": "available", "notes": "Chave do portão + porta principal",
			"created_at": t(2025, 1, 1), "updated_at": now,
		},
	}
	insertMany(ctx, db, "keys", keys)

	// Inspections
	inspections := []interface{}{
		bson.M{
			"_id": Inspection01, "tenant_id": TenantID,
			"property_id": Prop03, "contract_id": Contract01,
			"type": "entrada", "scheduled_date": t(2026, 1, 30),
			"completed_date": tp(2026, 1, 30),
			"inspector_id": AccountBroker1, "inspector_name": "Ana Oliveira",
			"status": "completed",
			"findings": []bson.M{
				{"room": "Sala/Quarto", "description": "Piso laminado em bom estado", "condition": "good", "photos": []string{}},
				{"room": "Banheiro", "description": "Rejunte precisa de reparo em 2 pontos", "condition": "fair", "photos": []string{}},
				{"room": "Cozinha", "description": "Eletrodomésticos funcionando (geladeira, micro-ondas, fogão)", "condition": "good", "photos": []string{}},
			},
			"notes":      "Imóvel em boas condições gerais. Mobília conforme inventário.",
			"created_at": t(2026, 1, 25), "updated_at": now,
		},
		bson.M{
			"_id": Inspection02, "tenant_id": TenantID,
			"property_id": Prop08, "contract_id": Contract02,
			"type": "entrada", "scheduled_date": t(2025, 10, 18),
			"completed_date": tp(2025, 10, 18),
			"inspector_id": AccountBroker2, "inspector_name": "Pedro Santos",
			"status": "completed",
			"findings": []bson.M{
				{"room": "Sala", "description": "Pintura em bom estado, piso de porcelanato sem danos", "condition": "good", "photos": []string{}},
				{"room": "Quarto 1 (suíte)", "description": "Armários embutidos funcionando", "condition": "good", "photos": []string{}},
				{"room": "Cozinha", "description": "Bancada de granito com pequena marca de uso", "condition": "fair", "photos": []string{}},
			},
			"notes":      "Apartamento em ótimo estado. Registrada marca na bancada da cozinha.",
			"created_at": t(2025, 10, 15), "updated_at": now,
		},
		bson.M{
			"_id": Inspection03, "tenant_id": TenantID,
			"property_id": Prop01, "contract_id": "",
			"type": "periodica", "scheduled_date": t(2026, 4, 5),
			"inspector_id": AccountBroker1, "inspector_name": "Ana Oliveira",
			"status": "scheduled",
			"findings": []bson.M{},
			"notes":      "Vistoria periódica semestral do imóvel.",
			"created_at": t(2026, 3, 20), "updated_at": now,
		},
	}
	insertMany(ctx, db, "inspections", inspections)
}
