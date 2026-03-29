package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedCalendar(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-calendar...")

	now := time.Now()

	appointments := []interface{}{
		// Past appointments
		bson.M{
			"_id": Appt01, "display_id": "AGD-001", "tenant_id": TenantID,
			"title": "Visita - Apto Jardins com Lucas",
			"date": "2025-11-01", "time": "10:00", "end_time": "11:00",
			"type": "Visita", "priority": "Alta",
			"client": "Lucas Ribeiro", "lead_id": Lead05,
			"property": "Apartamento Jardins - 3 Quartos", "property_id": Prop01,
			"agent": "Ana Oliveira", "agent_id": Broker01,
			"status": "Concluido",
			"description": "Primeira visita ao apartamento. Cliente gostou muito do imóvel.",
			"created_at": t(2025, 10, 28), "updated_at": now,
		},
		bson.M{
			"_id": Appt02, "display_id": "AGD-002", "tenant_id": TenantID,
			"title": "Assinatura contrato - Studio Pinheiros",
			"date": "2026-02-01", "time": "14:00", "end_time": "15:30",
			"type": "Assinatura", "priority": "Alta",
			"client": "Gustavo Teixeira", "lead_id": Lead13,
			"property": "Studio Pinheiros - Mobiliado", "property_id": Prop03,
			"agent": "Ana Oliveira", "agent_id": Broker01,
			"status": "Concluido",
			"description": "Assinatura do contrato de locação no escritório.",
			"created_at": t(2026, 1, 25), "updated_at": now,
		},
		bson.M{
			"_id": Appt03, "display_id": "AGD-003", "tenant_id": TenantID,
			"title": "Vistoria entrada - Studio Pinheiros",
			"date": "2026-01-30", "time": "09:00", "end_time": "10:30",
			"type": "Vistoria", "priority": "Media",
			"client": "Gustavo Teixeira", "lead_id": Lead13,
			"property": "Studio Pinheiros - Mobiliado", "property_id": Prop03,
			"agent": "Ana Oliveira", "agent_id": Broker01,
			"status": "Concluido",
			"description": "Vistoria de entrada com registro fotográfico.",
			"created_at": t(2026, 1, 20), "updated_at": now,
		},
		// Upcoming appointments
		bson.M{
			"_id": Appt04, "display_id": "AGD-004", "tenant_id": TenantID,
			"title": "Visita - Casa Vila Madalena com Beatriz",
			"date": "2026-04-02", "time": "10:00", "end_time": "11:30",
			"type": "Visita", "priority": "Alta",
			"client": "Beatriz Nascimento", "lead_id": Lead12,
			"property": "Casa Vila Madalena - Reformada", "property_id": Prop02,
			"agent": "Pedro Santos", "agent_id": Broker02,
			"status": "Confirmado",
			"description": "Visita agendada com a família. Cliente quer ver o quintal.",
			"created_at": t(2026, 3, 28), "updated_at": now,
		},
		bson.M{
			"_id": Appt05, "display_id": "AGD-005", "tenant_id": TenantID,
			"title": "Reunião - Negociação terreno Alphaville",
			"date": "2026-04-03", "time": "15:00", "end_time": "16:00",
			"type": "Reuniao", "priority": "Media",
			"client": "Thiago Barbosa", "lead_id": Lead15,
			"property": "Terreno Alphaville - 600m²", "property_id": Prop07,
			"agent": "Pedro Santos", "agent_id": Broker02,
			"status": "Agendado",
			"description": "Reunião para discutir contraproposta do proprietário.",
			"created_at": t(2026, 3, 27), "updated_at": now,
		},
		bson.M{
			"_id": Appt06, "display_id": "AGD-006", "tenant_id": TenantID,
			"title": "Visita - Cobertura Itaim com Isabela",
			"date": "2026-04-05", "time": "11:00", "end_time": "12:30",
			"type": "Visita", "priority": "Alta",
			"client": "Isabela Moreira", "lead_id": Lead14,
			"property": "Cobertura Duplex Itaim Bibi", "property_id": Prop04,
			"agent": "Mariana Costa", "agent_id": Broker03,
			"status": "Agendado",
			"description": "Cliente VIP do Rio, visita a cobertura do Itaim.",
			"created_at": t(2026, 3, 29), "updated_at": now,
		},
		bson.M{
			"_id": Appt07, "display_id": "AGD-007", "tenant_id": TenantID,
			"title": "Vistoria periódica - Apto Jardins",
			"date": "2026-04-05", "time": "14:00", "end_time": "15:30",
			"type": "Vistoria", "priority": "Baixa",
			"client": "Roberto Mendes", "lead_id": Lead01,
			"property": "Apartamento Jardins - 3 Quartos", "property_id": Prop01,
			"agent": "Ana Oliveira", "agent_id": Broker01,
			"status": "Agendado",
			"description": "Vistoria periódica semestral.",
			"created_at": t(2026, 3, 20), "updated_at": now,
		},
		bson.M{
			"_id": Appt08, "display_id": "AGD-008", "tenant_id": TenantID,
			"title": "Visita - Sala Faria Lima",
			"date": "2026-04-01", "time": "09:00", "end_time": "10:00",
			"type": "Visita", "priority": "Media",
			"client": "Empresa XYZ", "lead_id": "",
			"property": "Sala Comercial Faria Lima", "property_id": Prop05,
			"agent": "Pedro Santos", "agent_id": Broker02,
			"status": "Confirmado",
			"description": "Visita de representante da Empresa XYZ para locação comercial.",
			"created_at": t(2026, 3, 28), "updated_at": now,
		},
	}
	insertMany(ctx, db, "appointments", appointments)
}
