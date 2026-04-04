package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

func seedComm(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-comm...")

	now := time.Now()

	// Channels - note: toca-comm uses non-standard bson tags (e.g. "tenantid", "createdby")
	channels := []interface{}{
		bson.M{
			"id": Channel01, "tenantid": TenantID,
			"name": "Lead - Lucas Ribeiro", "type": "lead", "status": "open",
			"participants": []string{AccountBroker1, AccountAdmin},
			"entityid": Lead05, "entitytype": "lead",
			"createdby": AccountBroker1,
			"createdat": t(2025, 10, 20), "updatedat": now,
		},
		bson.M{
			"id": Channel02, "tenantid": TenantID,
			"name": "Lead - Isabela Moreira", "type": "lead", "status": "open",
			"participants": []string{AccountBroker3, AccountAdmin},
			"entityid": Lead14, "entitytype": "lead",
			"createdby": AccountBroker3,
			"createdat": t(2026, 3, 10), "updatedat": now,
		},
		bson.M{
			"id": Channel03, "tenantid": TenantID,
			"name": "Deal - Apto Jardins (Venda)", "type": "deal", "status": "open",
			"participants": []string{AccountBroker1, AccountBroker2, AccountAdmin},
			"entityid": Deal01, "entitytype": "deal",
			"createdby": AccountBroker1,
			"createdat": t(2025, 11, 5), "updatedat": now,
		},
		bson.M{
			"id": Channel04, "tenantid": TenantID,
			"name": "Deal - Studio Pinheiros (Aluguel)", "type": "deal", "status": "open",
			"participants": []string{AccountBroker1, AccountAdmin},
			"entityid": Deal03, "entitytype": "deal",
			"createdby": AccountBroker1,
			"createdat": t(2026, 1, 10), "updatedat": now,
		},
		bson.M{
			"id": Channel05, "tenantid": TenantID,
			"name": "Equipe - Corretores", "type": "group", "status": "open",
			"participants": []string{AccountAdmin, AccountBroker1, AccountBroker2, AccountBroker3},
			"createdby": AccountAdmin,
			"createdat": t(2024, 1, 1), "updatedat": now,
		},
	}
	insertMany(ctx, db, "channels", channels)

	// Messages
	messages := []interface{}{
		// Channel 1 - Lead Lucas
		msg(Channel01, AccountBroker1, "Ana Oliveira", "Novo lead interessado no apto dos Jardins. Vou entrar em contato hoje.", t(2025, 10, 20)),
		msg(Channel01, AccountAdmin, "Carlos Silva", "Ótimo! Ele tem perfil de compra? Viu pelo site?", t(2025, 10, 20).Add(30*time.Minute)),
		msg(Channel01, AccountBroker1, "Ana Oliveira", "Sim, veio pelo site. Já agendei visita para semana que vem.", t(2025, 10, 20).Add(45*time.Minute)),
		msg(Channel01, AccountBroker1, "Ana Oliveira", "Visita realizada! Cliente adorou o imóvel. Vai fazer proposta.", t(2025, 11, 1)),
		msg(Channel01, AccountAdmin, "Carlos Silva", "Excelente! Mantém ele engajado. Esse apto tem bastante procura.", t(2025, 11, 1).Add(time.Hour)),

		// Channel 2 - Lead Isabela
		msg(Channel02, AccountBroker3, "Mariana Costa", "Lead do ZAP Imóveis - Isabela Moreira, interessada no apto Copacabana.", t(2026, 3, 10)),
		msg(Channel02, AccountBroker3, "Mariana Costa", "Fiz contato, ela mora no RJ. Quer alugar o apto da Atlântica.", t(2026, 3, 12)),
		msg(Channel02, AccountAdmin, "Carlos Silva", "Bom lead! Consegue agendar visita presencial?", t(2026, 3, 12).Add(2*time.Hour)),
		msg(Channel02, AccountBroker3, "Mariana Costa", "Visita agendada. Ela gostou bastante, enviei proposta de R$ 5.200/mês.", t(2026, 3, 18)),
		msg(Channel02, AccountBroker3, "Mariana Costa", "Proposta aceita pelo proprietário! Vamos para análise cadastral.", t(2026, 3, 22)),

		// Channel 3 - Deal Apto Jardins
		msg(Channel03, AccountBroker1, "Ana Oliveira", "Deal criado para venda do apto Jardins. Lucas fez proposta de R$ 1.700.000.", t(2025, 11, 5)),
		msg(Channel03, AccountBroker2, "Pedro Santos", "Proprietário quer pelo menos R$ 1.800.000. Vamos negociar.", t(2025, 11, 6)),
		msg(Channel03, AccountBroker1, "Ana Oliveira", "Lucas fez contraproposta de R$ 1.800.000 com financiamento. Entrada de R$ 400k.", t(2025, 11, 20)),
		msg(Channel03, AccountAdmin, "Carlos Silva", "Boa proposta. @Pedro, consegue validar com o proprietário?", t(2025, 11, 20).Add(3*time.Hour)),

		// Channel 4 - Deal Studio Pinheiros
		msg(Channel04, AccountBroker1, "Ana Oliveira", "Locação do studio fechada! Gustavo assinou contrato.", t(2026, 2, 1)),
		msg(Channel04, AccountAdmin, "Carlos Silva", "Parabéns! Primeiro aluguel já foi cobrado?", t(2026, 2, 1).Add(time.Hour)),
		msg(Channel04, AccountBroker1, "Ana Oliveira", "Sim, pagou via Pix no dia 04/02. Tudo certo!", t(2026, 2, 5)),

		// Channel 5 - Grupo corretores
		msg(Channel05, AccountAdmin, "Carlos Silva", "Bom dia equipe! Reunião semanal amanhã às 9h. Pauta: metas do trimestre.", t(2026, 3, 24)),
		msg(Channel05, AccountBroker1, "Ana Oliveira", "Confirmo presença! Tenho updates sobre os deals em andamento.", t(2026, 3, 24).Add(30*time.Minute)),
		msg(Channel05, AccountBroker2, "Pedro Santos", "Estarei lá. Quero discutir o lead do terreno em Alphaville.", t(2026, 3, 24).Add(45*time.Minute)),
		msg(Channel05, AccountBroker3, "Mariana Costa", "Confirmado! Trago novidades do lead do Rio.", t(2026, 3, 24).Add(time.Hour)),
		msg(Channel05, AccountAdmin, "Carlos Silva", "Lembrem-se: temos 2 visitas agendadas essa semana. Ana e Pedro, confirmar com os clientes.", t(2026, 3, 28)),
	}
	insertMany(ctx, db, "messages", messages)

	// Templates
	templates := []interface{}{
		bson.M{
			"id": "tpl-comm-001", "tenantid": TenantID,
			"name": "Boas-vindas ao Lead", "category": "lead",
			"content":   "Olá {{nome}}! Sou {{corretor}} da Toca Imobiliária. Vi que você demonstrou interesse em nossos imóveis. Como posso ajudá-lo(a)?",
			"variables": []string{"nome", "corretor"},
			"createdby": AccountAdmin, "createdat": t(2024, 1, 1),
		},
		bson.M{
			"id": "tpl-comm-002", "tenantid": TenantID,
			"name": "Follow-up após visita", "category": "follow_up",
			"content":   "Olá {{nome}}! Gostaria de saber o que achou da visita ao imóvel {{imovel}}. Ficou com alguma dúvida? Posso agendar uma nova visita ou apresentar outras opções.",
			"variables": []string{"nome", "imovel"},
			"createdby": AccountAdmin, "createdat": t(2024, 1, 1),
		},
		bson.M{
			"id": "tpl-comm-003", "tenantid": TenantID,
			"name": "Envio de proposta", "category": "proposal",
			"content":   "Olá {{nome}}! Segue a proposta para o imóvel {{imovel}} no valor de R$ {{valor}}. Condições: {{condicoes}}. Aguardo seu retorno!",
			"variables": []string{"nome", "imovel", "valor", "condicoes"},
			"createdby": AccountAdmin, "createdat": t(2024, 1, 1),
		},
	}
	insertMany(ctx, db, "templates", templates)
}

// msg creates a message bson document for toca-comm.
func msg(channelID, senderID, senderName, content string, sentAt time.Time) interface{} {
	var avatar string
	switch senderID {
	case AccountAdmin:
		avatar = "https://randomuser.me/api/portraits/men/50.jpg"
	case AccountBroker1:
		avatar = "https://randomuser.me/api/portraits/women/44.jpg"
	case AccountBroker2:
		avatar = "https://randomuser.me/api/portraits/men/45.jpg"
	case AccountBroker3:
		avatar = "https://randomuser.me/api/portraits/women/46.jpg"
	}

	return bson.M{
		"id":                fmt.Sprintf("msg-%s-%d", channelID[len(channelID)-4:], sentAt.UnixNano()),
		"channelid":         channelID,
		"tenantid":          TenantID,
		"senderid":          senderID,
		"sendername":        senderName,
		"sender_avatar_url": avatar,
		"content":           content,
		"contenttype":       "text",
		"sentat":            sentAt,
		"readby":            []string{senderID},
	}
}
