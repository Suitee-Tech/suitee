package services

import (
	"encoding/json"
	"fmt"
	"strings"
)

func summarizeToolResult(toolName, output, userMessage string) (string, bool) {
	var obj map[string]any
	if err := json.Unmarshal([]byte(output), &obj); err != nil {
		return "Não consegui interpretar a resposta da ferramenta. Tente novamente.", true
	}

	data := obj["data"]
	meta, _ := obj["meta"].(map[string]any)
	listWanted := userExplicitlyRequestsList(userMessage)

	switch toolName {
	case "create_deal_from_lead_and_property":
		dealID := firstString(obj, "deal_id")
		if dealID == "" {
			return "A ação foi executada, mas não consegui identificar o deal criado.", true
		}
		if !listWanted {
			out := "### Deal criado\n\n" +
				"- ID: " + dealID + "\n" +
				"- Próximo passo sugerido: revisar checklist e avançar para proposta.\n\n" +
				"Quer que eu abra o deal ou inicie o checklist?"
			return out, true
		}
		opsCount := 0
		if ops, ok := obj["ops"].([]any); ok {
			opsCount = len(ops)
		}
		block := suiteeCardsBlock{
			Title: "Deal",
			Items: []suiteeCardItem{
				{
					Key:          dealID,
					Title:        "Deal criado",
					Subtitle:     "ID " + dealID,
					Badges:       []string{fmt.Sprintf("%d operações", opsCount)},
					StatusColor:  "green",
					OpenPath:     "/esteira/deals/" + dealID,
					Copy:         dealID,
					ActionPrompt: "Sugira os próximos passos imediatos para este deal (checklist, proposta e pendências).",
				},
			},
		}
		return mustSuiteeCards(block), true

	case "search_leads":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei leads para esse filtro. Se quiser, posso listar por outro status (ex.: novo, contato, agendado) ou criar um lead agora.", true
		}
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Encontrei leads, mas não consegui listar os itens retornados. Quer que eu tente novamente com outro limite?", true
		}
		if !listWanted {
			return formatLeadsMarkdown(items, total), true
		}
		block := suiteeCardsBlock{
			Title: "Leads",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			name := firstString(m, "name", "full_name", "title")
			status := firstString(m, "status", "stage")
			assignee := firstString(m, "assignee_name", "broker_name", "owner_name")
			phone := firstString(m, "phone", "whatsapp")
			email := firstString(m, "email")
			createdAt := firstString(m, "created_at", "createdAt")

			sub := strings.TrimSpace(assignee)
			if sub == "" && phone != "" {
				sub = phone
			}
			badges := make([]string, 0, 3)
			if status != "" {
				badges = append(badges, humanizeLeadStatus(status))
			}
			if assignee != "" {
				badges = append(badges, assignee)
			}

			openPath := ""
			if id != "" {
				openPath = "/leads/" + id
			}
			copyText := strings.TrimSpace(name)
			if phone != "" {
				copyText += " — " + phone
			}
			actionPrompt := "Sugira os próximos 3 passos para o lead \"" + strings.TrimSpace(name) + "\" com base no status atual."

			metadata := make([]suiteeCardMetadata, 0, 2)
			if phone != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "phone", Value: phone})
			}
			if createdAt != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "date", Value: createdAt})
			}
			details := make([]suiteeCardDetail, 0, 4)
			if email != "" {
				details = append(details, suiteeCardDetail{Label: "Email", Value: email})
			}
			if assignee != "" {
				details = append(details, suiteeCardDetail{Label: "Responsável", Value: assignee})
			}

			block.Items = append(block.Items, suiteeCardItem{
				Key:          id,
				Title:        strings.TrimSpace(name),
				Subtitle:     sub,
				Badges:       badges,
				StatusColor:  statusColorFromStatus(status),
				OpenPath:     openPath,
				Copy:         copyText,
				ActionPrompt: actionPrompt,
				Metadata:     metadata,
				Details:      details,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei leads, mas não consegui montar a lista. Quer que eu tente novamente com outro limite?", true
		}
		return mustSuiteeCards(block), true

	case "search_properties":
		total := intFromAny(meta["total"])
		if total == 0 {
			return "Não encontrei imóveis para esse filtro. Se quiser, posso buscar por tipo/status diferentes ou cadastrar um imóvel.", true
		}
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Encontrei imóveis, mas não consegui listar os itens retornados. Quer que eu tente novamente com outro filtro?", true
		}
		if !listWanted {
			return formatPropertiesMarkdown(items, total), true
		}
		block := suiteeCardsBlock{
			Title: "Imóveis",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			title := firstString(m, "title", "name", "reference", "code")
			status := firstString(m, "status")
			pType := firstString(m, "type", "property_type")
			price := firstString(m, "price", "value")
			if price == "" {
				if v := nestedNumber(m, "pricing", "sale_price", "current_amount"); v > 0 {
					price = fmt.Sprintf("%.0f", v)
				} else if v := nestedNumber(m, "pricing", "rent_price", "current_amount"); v > 0 {
					price = fmt.Sprintf("%.0f", v)
				}
			}
			priceFmt := formatCurrencyBRL(price)
			neighborhood := nestedString(m, "address", "neighborhood")
			city := nestedString(m, "address", "city")
			bedrooms := nestedNumber(m, "features", "bedrooms")
			bathrooms := nestedNumber(m, "features", "bathrooms")
			area := nestedNumber(m, "areas", "total")

			badges := make([]string, 0, 3)
			if pType != "" {
				badges = append(badges, humanizePropertyType(pType))
			}
			if status != "" {
				badges = append(badges, humanizePropertyStatus(status))
			}
			sub := strings.TrimSpace(priceFmt)

			openPath := ""
			if id != "" {
				openPath = "/imoveis/" + id
			}
			copyText := strings.TrimSpace(title)
			actionPrompt := "Resuma os pontos fortes do imóvel \"" + strings.TrimSpace(title) + "\" e sugira o melhor próximo passo comercial."

			metadata := make([]suiteeCardMetadata, 0, 2)
			if priceFmt != "" {
				metadata = append(metadata, suiteeCardMetadata{Kind: "currency", Value: priceFmt})
			}
			details := make([]suiteeCardDetail, 0, 6)
			loc := strings.TrimSpace(strings.Trim(strings.Join([]string{neighborhood, city}, " · "), " ·"))
			if loc != "" {
				details = append(details, suiteeCardDetail{Label: "Local", Value: loc})
			}
			if bedrooms > 0 {
				details = append(details, suiteeCardDetail{Label: "Quartos", Value: fmt.Sprintf("%d", int(bedrooms))})
			}
			if bathrooms > 0 {
				details = append(details, suiteeCardDetail{Label: "Banheiros", Value: fmt.Sprintf("%d", int(bathrooms))})
			}
			if area > 0 {
				details = append(details, suiteeCardDetail{Label: "Área", Value: fmt.Sprintf("%.0f m²", area)})
			}

			block.Items = append(block.Items, suiteeCardItem{
				Key:          id,
				Title:        strings.TrimSpace(title),
				Subtitle:     sub,
				Badges:       badges,
				StatusColor:  statusColorFromStatus(status),
				OpenPath:     openPath,
				Copy:         copyText,
				ActionPrompt: actionPrompt,
				Metadata:     metadata,
				Details:      details,
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei imóveis, mas não consegui montar a lista. Quer que eu refine por tipo/status?", true
		}
		return mustSuiteeCards(block), true

	case "get_calendar_events", "search_appointments":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei compromissos na agenda para esse período/filtro. Quer que eu busque com um limite maior?", true
		}
		if !listWanted {
			return formatAgendaMarkdown(items), true
		}
		return summarizeAppointmentsCards(items), true

	case "get_matched_properties":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei imóveis compatíveis com o perfil atual deste lead. Ajuste a faixa de interesse ou o tipo de imóvel para ampliar a busca.", true
		}
		return summarizeMatchedProperties(items), true

	case "search_charges", "get_financial_charges":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei cobranças para esse filtro.", true
		}
		return summarizeFinancialList("Cobranças", "/financeiro/cobrancas", items, "customer_name", "status", "amount", "due_date"), true

	case "search_transfers", "get_financial_transfers":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei repasses para esse filtro.", true
		}
		return summarizeFinancialList("Repasses", "/financeiro/repasses", items, "owner_name", "status", "net_amount", "scheduled_date"), true

	case "get_contracts":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei contratos para esse filtro.", true
		}
		return summarizeContractsList(items), true

	case "search_inspections":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei vistorias para esse filtro.", true
		}
		return summarizeInspectionsList(items), true

	case "search_tickets":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei chamados operacionais para esse filtro.", true
		}
		return summarizeTicketsList(items), true

	case "get_brokers", "search_brokers":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei corretores cadastrados para esse filtro.", true
		}
		return summarizeBrokersList(items), true

	case "list_checklist_templates":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Nenhum template de checklist cadastrado no momento.", true
		}
		return summarizeChecklistTemplates(items), true

	case "get_deal_stats":
		if dm, ok := data.(map[string]any); ok && dm != nil {
			return summarizeDealStats(dm), true
		}

	case "get_financial_summary", "get_financial_dashboard":
		if dm, ok := data.(map[string]any); ok && dm != nil {
			return summarizeKeyMetricsMarkdown("Resumo financeiro", dm), true
		}

	case "get_deals_pipeline":
		items, ok := data.([]any)
		if !ok || len(items) == 0 {
			return "Não encontrei deals no pipeline com esse filtro. Quer que eu busque sem filtro de status?", true
		}
		if !listWanted {
			return formatPipelineMarkdown(items), true
		}
		if isPipelineAggregate(items) {
			return formatPipelineMarkdown(items), true
		}
		block := suiteeCardsBlock{
			Title: "Pipeline",
			Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
		}
		for i, it := range items {
			if i >= 10 {
				break
			}
			m, _ := it.(map[string]any)
			id := firstString(m, "id")
			title := firstString(m, "title", "name", "customer_name")
			stage := firstString(m, "stage", "status")
			value := firstString(m, "value", "amount", "total_value")
			valueFmt := formatCurrencyBRL(value)

			badges := make([]string, 0, 2)
			if stage != "" {
				badges = append(badges, humanizeDealStage(stage))
			}
			sub := strings.TrimSpace(valueFmt)

			openPath := "/esteira"
			if id != "" {
				openPath = "/esteira/deals/" + id
			}
			copyText := strings.TrimSpace(title)
			if stage != "" {
				copyText += " — " + humanizeDealStage(stage)
			}
			if valueFmt != "" {
				copyText += " — " + valueFmt
			}
			actionPrompt := "Sugira a próxima ação mais provável para avançar este deal: \"" + strings.TrimSpace(title) + "\"."

			block.Items = append(block.Items, suiteeCardItem{
				Key:          id,
				Title:        strings.TrimSpace(title),
				Subtitle:     sub,
				Badges:       badges,
				StatusColor:  statusColorFromStatus(stage),
				OpenPath:     openPath,
				Copy:         copyText,
				ActionPrompt: actionPrompt,
				Metadata: func() []suiteeCardMetadata {
					if valueFmt == "" {
						return nil
					}
					return []suiteeCardMetadata{{Kind: "currency", Value: valueFmt}}
				}(),
			})
		}
		if len(block.Items) == 0 {
			return "Encontrei deals no pipeline, mas não consegui montar a lista. Quer que eu tente novamente com outro filtro?", true
		}
		return mustSuiteeCards(block), true

	case "get_deal_by_id", "update_deal_status", "init_deal_checklist", "add_deal_checklist_item", "update_deal_checklist_item_status", "solicit_deal_checklist_item", "remove_deal_checklist_item":
		dm, ok := data.(map[string]any)
		if !ok || dm == nil {
			return "Encontrei dados do deal, mas não consegui montar a visualização. Tente novamente.", true
		}
		if !listWanted {
			return formatDealMarkdown(dm), true
		}
		return mustSuiteeCards(buildDealCards(dm)), true
	}

	_ = userMessage
	return "A ferramenta retornou dados. Quer que eu resuma os principais itens?", false
}

func summarizeAppointmentsCards(items []any) string {
	block := suiteeCardsBlock{
		Title: "Agenda",
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		id := firstString(m, "id")
		title := firstString(m, "title", "name", "summary")
		d := firstString(m, "date")
		tm := firstString(m, "time")
		when := formatDateTimePtBR(firstString(m, "start_at", "start", "starts_at"))
		if when == "" && d != "" {
			when = formatDateTimePtBR(d)
			if tm != "" {
				when += " " + tm
			}
		}
		st := humanizeOperationalStatus(firstString(m, "status"))
		kind := humanizeOperationalStatus(firstString(m, "type"))
		client := firstString(m, "client", "client_name")
		subParts := make([]string, 0, 2)
		if when != "" {
			subParts = append(subParts, when)
		}
		if client != "" {
			subParts = append(subParts, client)
		}
		badges := make([]string, 0, 2)
		if kind != "" {
			badges = append(badges, kind)
		}
		if st != "" {
			badges = append(badges, st)
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:         id,
			Title:       strings.TrimSpace(title),
			Subtitle:    strings.Join(subParts, " · "),
			Badges:      badges,
			StatusColor: statusColorFromStatus(firstString(m, "status")),
			OpenPath:    "/agenda",
		})
	}
	if len(block.Items) == 0 {
		return formatAgendaMarkdown(items)
	}
	return mustSuiteeCards(block)
}

func summarizeMatchedProperties(items []any) string {
	block := suiteeCardsBlock{
		Title: "Imóveis compatíveis",
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		prop, _ := m["property"].(map[string]any)
		if prop == nil {
			prop = m
		}
		id := firstString(prop, "id", "property_id")
		title := firstString(prop, "title", "name")
		if title == "" {
			title = "Imóvel"
		}
		score := firstString(m, "score", "match_score")
		priceFmt := formatCurrencyAny(m["price"])
		if priceFmt == "" {
			priceFmt = formatCurrencyAny(prop["sale_price"])
		}
		badges := make([]string, 0, 3)
		if score != "" {
			badges = append(badges, "Compatibilidade "+score+"%")
		}
		if pt := humanizePropertyType(firstString(prop, "property_type", "type")); pt != "" {
			badges = append(badges, pt)
		}
		openPath := "/imoveis"
		if id != "" {
			openPath = "/imoveis/" + id
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:          id,
			Title:        title,
			Subtitle:     priceFmt,
			Badges:       badges,
			StatusColor:  "green",
			OpenPath:     openPath,
			ActionPrompt: "Crie uma proposta ou agende visita para o imóvel \"" + title + "\".",
		})
	}
	if len(block.Items) == 0 {
		return "Encontrei imóveis compatíveis, mas sem campos exibíveis."
	}
	return mustSuiteeCards(block)
}

func summarizeFinancialList(title, openPath string, items []any, partyKey, statusKey, amountKey, dateKey string) string {
	block := suiteeCardsBlock{
		Title: title,
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		id := firstString(m, "id")
		party := firstString(m, partyKey, "debtor_name", "description", "title")
		if party == "" {
			party = title
		}
		stRaw := firstString(m, statusKey)
		st := humanizeOperationalStatus(stRaw)
		amt := formatCurrencyAny(m[amountKey])
		if amt == "" {
			amt = formatCurrencyAny(m["amount"])
		}
		dt := formatDateTimePtBR(firstString(m, dateKey, "created_at"))
		subParts := make([]string, 0, 2)
		if amt != "" {
			subParts = append(subParts, amt)
		}
		if dt != "" {
			subParts = append(subParts, "Venc./Data: "+dt)
		}
		var badges []string
		if st != "" {
			badges = []string{st}
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:         id,
			Title:       party,
			Subtitle:    strings.Join(subParts, " · "),
			Badges:      badges,
			StatusColor: statusColorFromStatus(stRaw),
			OpenPath:    openPath,
		})
	}
	if len(block.Items) == 0 {
		return "Encontrei registros em " + title + "."
	}
	return mustSuiteeCards(block)
}

func summarizeContractsList(items []any) string {
	block := suiteeCardsBlock{
		Title: "Contratos",
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		id := firstString(m, "id")
		title := firstString(m, "property_title", "client", "title")
		if title == "" {
			title = "Contrato"
		}
		cType := humanizeDealType(firstString(m, "type"))
		stRaw := firstString(m, "status")
		st := humanizeOperationalStatus(stRaw)
		val := formatCurrencyAny(m["value"])
		badges := make([]string, 0, 2)
		if cType != "" {
			badges = append(badges, cType)
		}
		if st != "" {
			badges = append(badges, st)
		}
		openPath := "/contratos"
		if id != "" {
			openPath = "/contratos/" + id
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:         id,
			Title:       title,
			Subtitle:    val,
			Badges:      badges,
			StatusColor: statusColorFromStatus(stRaw),
			OpenPath:    openPath,
		})
	}
	return mustSuiteeCards(block)
}

func summarizeInspectionsList(items []any) string {
	block := suiteeCardsBlock{
		Title: "Vistorias",
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		id := firstString(m, "id")
		inspector := firstString(m, "inspector_name")
		when := formatDateTimePtBR(firstString(m, "scheduled_date"))
		stRaw := firstString(m, "status")
		st := humanizeOperationalStatus(stRaw)
		kind := humanizeOperationalStatus(firstString(m, "type"))
		title := "Vistoria"
		if kind != "" {
			title += " (" + kind + ")"
		}
		sub := strings.TrimSpace(when)
		if inspector != "" {
			if sub != "" {
				sub += " · "
			}
			sub += inspector
		}
		var badges []string
		if st != "" {
			badges = []string{st}
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:         id,
			Title:       title,
			Subtitle:    sub,
			Badges:      badges,
			StatusColor: statusColorFromStatus(stRaw),
			OpenPath:    "/vistorias",
		})
	}
	return mustSuiteeCards(block)
}

func summarizeTicketsList(items []any) string {
	block := suiteeCardsBlock{
		Title: "Chamados",
		Items: make([]suiteeCardItem, 0, minInt(len(items), 10)),
	}
	for i, it := range items {
		if i >= 10 {
			break
		}
		m, _ := it.(map[string]any)
		id := firstString(m, "id")
		subject := firstString(m, "subject", "title")
		if subject == "" {
			subject = "Chamado"
		}
		stRaw := firstString(m, "status")
		st := humanizeOperationalStatus(stRaw)
		prio := firstString(m, "priority")
		badges := make([]string, 0, 2)
		if st != "" {
			badges = append(badges, st)
		}
		if prio != "" {
			badges = append(badges, prio)
		}
		block.Items = append(block.Items, suiteeCardItem{
			Key:         id,
			Title:       subject,
			Subtitle:    firstString(m, "requester_name", "category"),
			Badges:      badges,
			StatusColor: statusColorFromStatus(stRaw),
			OpenPath:    "/chamados",
		})
	}
	return mustSuiteeCards(block)
}

func summarizeBrokersList(items []any) string {
	var b strings.Builder
	b.WriteString(fmt.Sprintf("### Corretores (%d)\n\n", len(items)))
	for i, it := range items {
		if i >= 15 {
			break
		}
		m, _ := it.(map[string]any)
		name := firstString(m, "name", "full_name")
		role := firstString(m, "role")
		if name == "" {
			continue
		}
		line := "- **" + name + "**"
		if role != "" {
			line += " · " + role
		}
		b.WriteString(line + "\n")
	}
	return strings.TrimSpace(b.String())
}

func summarizeChecklistTemplates(items []any) string {
	var b strings.Builder
	b.WriteString(fmt.Sprintf("### Templates de checklist (%d)\n\n", len(items)))
	for i, it := range items {
		if i >= 15 {
			break
		}
		m, _ := it.(map[string]any)
		name := firstString(m, "name", "title")
		kind := firstString(m, "type", "deal_type")
		if name == "" {
			continue
		}
		line := "- **" + name + "**"
		if kind != "" {
			line += " (" + humanizeDealType(kind) + ")"
		}
		b.WriteString(line + "\n")
	}
	return strings.TrimSpace(b.String())
}

func summarizeDealStats(dm map[string]any) string {
	return summarizeKeyMetricsMarkdown("Indicadores da Esteira Digital", dm)
}

func summarizeKeyMetricsMarkdown(title string, dm map[string]any) string {
	var b strings.Builder
	b.WriteString("### " + title + "\n\n")
	labels := map[string]string{
		"total_received":       "Total recebido",
		"total_pending":        "A receber",
		"total_overdue":        "Em atraso",
		"delinquency_rate":     "Taxa de inadimplência",
		"overdue_count":        "Cobranças em atraso",
		"active_proposals":     "Propostas ativas",
		"monthly_sales_value":  "Volume mensal de vendas",
		"monthly_sales_count":  "Negócios no mês",
		"total_withdrawals":    "Total de saques/repasses",
		"pending_transfers":    "Repasses pendentes",
	}
	for k, label := range labels {
		v, ok := dm[k]
		if !ok || v == nil {
			continue
		}
		if strings.Contains(k, "rate") {
			b.WriteString(fmt.Sprintf("- %s: **%v%%**\n", label, v))
		} else if strings.Contains(k, "value") || strings.Contains(k, "total_") {
			if cur := formatCurrencyAny(v); cur != "" {
				b.WriteString(fmt.Sprintf("- %s: **%s**\n", label, cur))
			} else {
				b.WriteString(fmt.Sprintf("- %s: **%v**\n", label, v))
			}
		} else {
			b.WriteString(fmt.Sprintf("- %s: **%v**\n", label, v))
		}
	}
	out := strings.TrimSpace(b.String())
	if out == "### "+title {
		return "Resumo carregado com sucesso. Quer detalhar alguma categoria específica?"
	}
	return out
}
