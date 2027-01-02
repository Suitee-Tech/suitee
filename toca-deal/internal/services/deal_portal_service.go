package services

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/domain"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/timeutil"
	"github.com/oginoino/toca/pkg/virusscan"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	repository "github.com/oginoino/toca/toca-deal/internal/repositories"
)

// Client-facing deal operations live here to keep the core deal lifecycle
// independent from portal orchestration while preserving the same service API.

type ClientLeadResponse struct {
	DealID     string `json:"deal_id"`
	TenantID   string `json:"tenant_id"`
	LeadID     string `json:"lead_id,omitempty"`
	AccountID  string `json:"account_id,omitempty"`
	Role       string `json:"role,omitempty"`
	PropertyID string `json:"property_id,omitempty"`
}

func maskEmailForLog(email string) string {
	email = strings.TrimSpace(email)
	at := strings.LastIndex(email, "@")
	if at <= 0 {
		return ""
	}
	local, domain := email[:at], email[at+1:]
	if len(local) > 2 {
		local = local[:2]
	}
	return local + "***@" + domain
}

func callerDealParty(d *deal.Deal, accountID, email string) *deal.Party {
	if d == nil {
		return nil
	}
	if accountID != "" {
		for i := range d.Parties {
			if d.Parties[i].AccountID == accountID {
				return &d.Parties[i]
			}
		}
	}
	if email != "" {
		for i := range d.Parties {
			if strings.EqualFold(strings.TrimSpace(d.Parties[i].Email), strings.TrimSpace(email)) {
				return &d.Parties[i]
			}
		}
	}
	return nil
}

func isPrimaryCustomerRole(role deal.PartyRole) bool {
	return role == deal.PartyRoleBuyer || role == deal.PartyRoleTenant
}

func (s *DealService) GetMyLeads(ctx context.Context, accountID string) ([]ClientLeadResponse, error) {
	deals, err := s.portal().FindByPartyAccountID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	out := make([]ClientLeadResponse, 0)
	for _, d := range deals {
		leadID := ""
		role := ""
		var matchedRole deal.PartyRole
		for _, p := range d.Parties {
			if p.AccountID == accountID {
				leadID = p.LeadID
				matchedRole = p.Role
				role = string(p.Role)
				break
			}
		}
		if leadID == "" && isPrimaryCustomerRole(matchedRole) {
			leadID = d.CustomerID
		}
		out = append(out, ClientLeadResponse{
			DealID:     d.ID,
			TenantID:   d.TenantID,
			LeadID:     leadID,
			AccountID:  accountID,
			Role:       role,
			PropertyID: d.PropertyID,
		})
	}
	return out, nil
}

func (s *DealService) ListBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return s.portal().FindBySignerEmail(ctx, email)
}

func (s *DealService) ListBySignerIdentity(ctx context.Context, accountID, email string) ([]*deal.Deal, error) {
	return s.portal().FindBySignerIdentity(ctx, accountID, email)
}

// ErrPortalAccessDenied marca o negócio que não pertence ao cliente autenticado.
//
// A mensagem é a MESMA string histórica (`"deal not found or access denied"`)
// porque os handlers do portal a comparam por texto; o sentinel existe para que
// o mapeamento de status não dependa dessa comparação — e para separar "acesso
// negado" (403) de "serviço de destino falhou" (503), que antes caíam os dois
// no mesmo 403 e escondiam defeito de configuração como se fosse autorização.
var ErrPortalAccessDenied = errors.New("deal not found or access denied")

// ErrPortalUpstreamUnavailable marca falha ao falar com um serviço de destino
// (financeiro, calendário, ops) — nunca culpa do cliente.
var ErrPortalUpstreamUnavailable = errors.New("portal upstream service unavailable")

// ErrPortalTicketAccessDenied é o par de ErrPortalAccessDenied para chamados: o
// chamado não existe ou não é do cliente autenticado.
var ErrPortalTicketAccessDenied = errors.New("ticket not found or access denied")

func (s *DealService) findMyDeal(ctx context.Context, accountID, email, dealID string) (*deal.Deal, error) {
	deals, err := s.portal().FindBySignerIdentity(ctx, accountID, email)
	if err != nil {
		return nil, err
	}
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == dealID {
			found = d
			break
		}
	}
	if found == nil {
		return nil, ErrPortalAccessDenied
	}
	s.populateChecklistURLs(ctx, found)
	return found, nil
}

func (s *DealService) GetMyDealProperty(ctx context.Context, accountID, email, dealID string) (*portal.PropertySummary, error) {
	found, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}
	// O portal é cross-tenant: prefere a leitura no pool de serviço (a mesma
	// consulta do operador, sem o filtro de tenant que não se aplica ao cliente).
	if serviceReader, ok := s.propertyRepo.(interface {
		GetSummaryByIDService(context.Context, string, string, deal.Type) (*portal.PropertySummary, error)
	}); ok {
		return serviceReader.GetSummaryByIDService(ctx, found.TenantID, found.PropertyID, found.Type)
	}
	return s.propertyRepo.GetSummaryByID(ctx, found.TenantID, found.PropertyID, found.Type)
}

func (s *DealService) GetMyDealRecommendations(ctx context.Context, accountID, email, dealID string, limit int64) ([]*portal.PropertySummary, error) {
	found, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	var interest interface{}
	if s.leadRepo != nil {
		leadID := found.LeadID
		if leadID == "" {
			leadID = found.CustomerID
		}
		if leadID != "" {
			var (
				i   interface{}
				err error
			)
			if svcRepo, ok := s.leadRepo.(interface {
				GetInterestService(context.Context, string, string) (interface{}, error)
			}); ok {
				i, err = svcRepo.GetInterestService(ctx, found.TenantID, leadID)
			} else {
				i, err = s.leadRepo.GetInterest(ctx, found.TenantID, leadID)
			}
			if err == nil {
				interest = i
			}
		}
	}

	if svcRepo, ok := s.propertyRepo.(interface {
		ListRecommendationsService(context.Context, string, deal.Type, string, interface{}, int64) ([]*portal.PropertySummary, error)
	}); ok {
		return svcRepo.ListRecommendationsService(ctx, found.TenantID, found.Type, found.PropertyID, interest, limit)
	}
	return s.propertyRepo.ListRecommendations(ctx, found.TenantID, found.Type, found.PropertyID, interest, limit)
}

// ListMyChannels lista os canais do cliente do portal.
//
// SECURITY (achados A3/A9 da revisão de permissões de 2026-09-19): o toca-comm
// deixou de aceitar `?participant=` sem tenant (a chave interna listava canais
// de qualquer tenant). Como o cliente do portal tem `tenant_id` no token igual à
// própria conta (VerifyOTP), o tenant do canal não sai do token dele: sai dos
// vínculos dele com cada imobiliária — que é exatamente o conjunto de tenants
// cujos canais o portal deve mostrar. A lista é a união por participante dentro
// de cada um desses tenants.
//
// O vínculo NÃO é só o negócio: o corretor cadastra o cliente como LEAD, abre a
// conversa e só depois existe negócio — é o caso do proprietário convidado para
// o portal. Por isso os tenants vêm de negócios E de atendimentos
// (`ClientLeadTenants`). Derivando só de negócios, o cliente sem negócio não
// tinha tenant para consultar e via "Nenhuma conversa disponível" com a mensagem
// do corretor já enviada (incidente 2026-09-21).
//
// Dentro do tenant, a identidade casada é resolvida pelo toca-comm (conta do
// portal + leads vinculados): o canal aberto pelo painel nomeia o lead.
func (s *DealService) ListMyChannels(ctx context.Context, accountID string) ([]*clients.ChannelResponse, error) {
	tenants, leadTenantErr, err := s.clientTenants(ctx, accountID)
	if err != nil {
		return nil, err
	}

	seenChannel := map[string]bool{}
	out := make([]*clients.ChannelResponse, 0)
	var firstErr error
	for _, tenantID := range tenants {
		channels, cerr := s.commClient.ListChannelsByParticipant(ctx, tenantID, accountID)
		if cerr != nil {
			// Um tenant indisponível não pode apagar a lista dos outros: o
			// portal mostra o que deu para ler e a falha fica registrada.
			logger.Warn("portal.list_my_channels_failed",
				"event", "portal.list_my_channels_failed",
				"tenant_id", tenantID, "account_id", accountID, "error", cerr.Error())
			if firstErr == nil {
				firstErr = cerr
			}
			continue
		}
		for _, ch := range channels {
			if ch == nil || seenChannel[ch.ID] {
				continue
			}
			seenChannel[ch.ID] = true
			out = append(out, ch)
		}
	}

	// Se NENHUM tenant respondeu, o portal precisa saber: uma lista vazia por
	// indisponibilidade é indistinguível de "não tenho canais" e some com o
	// estado de erro da tela. A leitura dos atendimentos entra pelo mesmo motivo,
	// e só quando ela é a única explicação possível para a lista vazia.
	if len(out) == 0 {
		if firstErr == nil {
			firstErr = leadTenantErr
		}
		if firstErr != nil {
			return nil, firstErr
		}
	}

	sort.SliceStable(out, func(i, j int) bool { return out[i].UpdatedAt > out[j].UpdatedAt })
	return out, nil
}

// clientTenants reúne as imobiliárias com que a conta se relaciona: as dos
// negócios em que ela é parte/assinante e as dos atendimentos (leads) dela.
//
// Devolve os tenants, o erro da leitura de ATENDIMENTOS (não fatal: o cliente
// pode ter só negócios) e o erro da leitura de NEGÓCIOS (fatal — é a fonte
// histórica e a falha dela já interrompia a listagem).
func (s *DealService) clientTenants(ctx context.Context, accountID string) (tenants []string, leadErr error, fatalErr error) {
	deals, err := s.portal().FindByPartyAccountID(ctx, accountID)
	if err != nil {
		return nil, nil, err
	}

	tenants = make([]string, 0, len(deals))
	seenTenant := map[string]bool{}
	add := func(tenantID string) {
		tenantID = strings.TrimSpace(tenantID)
		if tenantID == "" || seenTenant[tenantID] {
			return
		}
		seenTenant[tenantID] = true
		tenants = append(tenants, tenantID)
	}
	for _, d := range deals {
		add(d.TenantID)
	}

	if s.leadRepo != nil {
		var (
			leadTenants []string
			lerr        error
		)
		if svcRepo, ok := s.leadRepo.(interface {
			ClientLeadTenantsService(context.Context, string) ([]string, error)
		}); ok {
			leadTenants, lerr = svcRepo.ClientLeadTenantsService(ctx, accountID)
		} else {
			leadTenants, lerr = s.leadRepo.ClientLeadTenants(ctx, accountID)
		}
		if lerr != nil {
			logger.Warn("portal.list_my_channels_lead_tenants_failed",
				"event", "portal.list_my_channels_lead_tenants_failed",
				"account_id", accountID, "error", lerr.Error())
			leadErr = lerr
		} else {
			for _, tenantID := range leadTenants {
				add(tenantID)
			}
		}
	}

	return tenants, leadErr, nil
}

func (s *DealService) GetMyDealChannel(ctx context.Context, accountID, email, dealID string) (*clients.ChannelResponse, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	var participants []string
	participants = append(participants, accountID)
	if foundDeal.BrokerID != "" {
		participants = append(participants, foundDeal.BrokerID)
	}

	tenantID, err := domain.NewTenantID(foundDeal.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", foundDeal.ID, err)
	}

	req := clients.EnsureChannelRequest{
		TenantID:     tenantID,
		DealID:       foundDeal.ID,
		Participants: participants,
	}

	return s.commClient.EnsureChannelForDeal(ctx, req)
}

// LookupBrokerForPortal resolves only the public display fields (name, avatar)
// of a deal's assigned broker via CRM internal API. Best-effort and nil-safe.
func (s *DealService) LookupBrokerForPortal(ctx context.Context, tenantID, brokerID string) (string, string) {
	if tenantID == "" || brokerID == "" || s.leadHydrator == nil {
		return "", ""
	}
	lookup, ok := s.leadHydrator.(interface {
		FindBrokerByID(context.Context, string, string) (*clients.BrokerDTO, error)
	})
	if !ok {
		return "", ""
	}
	b, err := lookup.FindBrokerByID(ctx, tenantID, brokerID)
	if err != nil || b == nil {
		return "", ""
	}
	return b.Name, b.Avatar
}

// OpenMyDealBrokerChannel opens (or reuses) a direct 1-to-1 chat channel
// between the authenticated client on the deal and the deal's assigned broker.
// Used when the client is linked to a deal without a matching CRM lead record.
func (s *DealService) OpenMyDealBrokerChannel(ctx context.Context, accountID, email, dealID string) (*clients.ChannelResponse, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.commClient == nil {
		return nil, fmt.Errorf("%w: messaging not configured", ErrPortalUpstreamUnavailable)
	}
	if strings.TrimSpace(foundDeal.BrokerID) == "" {
		return nil, fmt.Errorf("deal has no assigned broker")
	}

	participants := []string{foundDeal.BrokerID}
	seen := map[string]bool{foundDeal.BrokerID: true}
	add := func(id string) {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			return
		}
		seen[id] = true
		participants = append(participants, id)
	}
	add(accountID)

	clientName := ""
	for _, p := range foundDeal.Parties {
		if (accountID != "" && p.AccountID == accountID) || (email != "" && strings.EqualFold(strings.TrimSpace(p.Email), strings.TrimSpace(email))) {
			add(p.AccountID)
			if clientName == "" && strings.TrimSpace(p.Name) != "" {
				clientName = strings.TrimSpace(p.Name)
			}
		}
	}
	if len(participants) < 2 {
		return nil, fmt.Errorf("deal has no client account")
	}

	tenantID, err := domain.NewTenantID(foundDeal.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", foundDeal.ID, err)
	}

	channelName := "Conversa direta"
	if clientName != "" {
		channelName = fmt.Sprintf("Conversa com %s", clientName)
	}
	return s.commClient.EnsureDirectChannel(ctx, clients.EnsureChannelRequest{
		TenantID:     tenantID,
		DealID:       "",
		Name:         channelName,
		Participants: participants,
	})
}

func (s *DealService) GetMyDealAppointments(ctx context.Context, accountID, email, dealID string) ([]*clients.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if s.calendarClient == nil {
		return nil, clients.ErrCalendarUnavailable
	}
	appointments, err := s.calendarClient.ListAppointmentsByDeal(ctx, foundDeal.ID, clients.DealAppointmentScope{
		TenantID: foundDeal.TenantID,
		LeadIDs:  portalAppointmentLeadIDs(foundDeal, accountID, email),
	})
	if err != nil {
		return nil, err
	}
	for _, a := range appointments {
		if a != nil {
			a.CanManage = portalAppointmentOwned(foundDeal, a, accountID, email) &&
				portalAppointmentEditableIn(timeutil.LocationForTenant(ctx, foundDeal.TenantID), a)
		}
	}
	return appointments, nil
}

// Preserve pre-negotiation visits for the authenticated client's own leads.
func portalAppointmentLeadIDs(d *deal.Deal, accountID, email string) []string {
	ids := []string{}
	seen := map[string]bool{}
	add := func(id string) {
		if id != "" && !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	matches := func(account, address string) bool {
		return (accountID != "" && account == accountID) || (email != "" && strings.EqualFold(strings.TrimSpace(address), strings.TrimSpace(email)))
	}
	for _, party := range d.Parties {
		if matches(party.AccountID, party.Email) {
			add(party.LeadID)
		}
	}
	// Legacy deals may have signers without the newer party/lead linkage.
	if len(ids) == 0 {
		for _, signer := range d.Signers {
			if matches(signer.AccountID, signer.Email) && (signer.Role == deal.SignatoryRoleLocatario || signer.Role == deal.SignatoryRoleInquilino || signer.Role == deal.SignatoryRoleComprador) {
				if d.LeadID != "" {
					add(d.LeadID)
				} else {
					add(d.CustomerID)
				}
			}
		}
	}
	return ids
}

func portalChargeLookupContext(foundDeal *deal.Deal, accountID, email string) (string, string) {
	seen := map[string]bool{}
	ids := make([]string, 0, 6)
	addID := func(v string) {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			return
		}
		seen[v] = true
		ids = append(ids, v)
	}
	addID(accountID)

	var my *deal.Party
	for i := range foundDeal.Parties {
		p := &foundDeal.Parties[i]
		if (accountID != "" && p.AccountID == accountID) ||
			(email != "" && strings.EqualFold(strings.TrimSpace(p.Email), strings.TrimSpace(email))) {
			my = p
			break
		}
	}

	role := string(deal.SignatoryRoleLocatario)
	for _, signer := range foundDeal.Signers {
		if (accountID != "" && signer.AccountID == accountID) ||
			(email != "" && strings.EqualFold(strings.TrimSpace(signer.Email), strings.TrimSpace(email))) {
			role = string(signer.Role)
			break
		}
	}

	if my != nil {
		addID(my.ID)
		addID(my.LeadID)
		if my.Role == deal.PartyRoleOwner {
			role = "owner"
		} else if my.Role != "" && role == string(deal.SignatoryRoleLocatario) {
			role = string(my.Role)
		}
		for i := range foundDeal.Parties {
			p := &foundDeal.Parties[i]
			if p.Representation != nil && p.Representation.RepresentativePartyID == my.ID {
				addID(p.ID)
				addID(p.LeadID)
				if p.Role == deal.PartyRoleOwner {
					role = "owner"
				}
			}
		}
	}
	return strings.Join(ids, ","), role
}

func (s *DealService) GetMyDealCharges(ctx context.Context, accountID, email, dealID string) ([]*portal.Charge, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	customerQuery, role := portalChargeLookupContext(foundDeal, accountID, email)
	var contractIDs []string
	if s.contractRepo != nil {
		var (
			contractsList []*contract.Contract
			cerr          error
		)
		if svcRepo, ok := s.contractRepo.(interface {
			GetByDealIDService(context.Context, string, string) ([]*contract.Contract, error)
		}); ok {
			contractsList, cerr = svcRepo.GetByDealIDService(ctx, foundDeal.TenantID, foundDeal.ID)
		} else {
			contractsList, cerr = s.contractRepo.GetByDealID(ctx, foundDeal.TenantID, foundDeal.ID)
		}
		if cerr == nil {
			for _, c := range contractsList {
				if c != nil && strings.TrimSpace(c.ID) != "" {
					contractIDs = append(contractIDs, strings.TrimSpace(c.ID))
				}
			}
		}
	}

	// O tenant do NEGÓCIO vai explícito: a rota interna do toca-financial resolve
	// o tenant pela credencial e recusa chamada de serviço sem ele (achado A3).
	// Sem isto a tela Financeiro do portal recebia 403 do próprio handler, que
	// traduzia o 400 de parâmetro ausente como "acesso negado".
	charges, err := s.financialClient.ListChargesByCustomerWithContract(
		ctx, foundDeal.TenantID, foundDeal.ID, strings.Join(contractIDs, ","), customerQuery, role,
	)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrPortalUpstreamUnavailable, err)
	}
	return mapPortalChargesInLocation(charges, time.Now(), timeutil.LocationForTenant(ctx, foundDeal.TenantID)), nil
}

// mapPortalCharges converte a cobrança da rota interna do toca-financial no que
// o portal do cliente pode ver (G32 do plano de inadimplência).
//
// Multa (`late_fee`), juros (`interest`) e desconto (`discount`) vêm prontos da
// origem — o domínio `charge.Charge` já os expõe e a rota interna devolve o
// JSON do domínio direto, então aqui é mapeamento, não cálculo de encargo.
//
// `days_overdue` é a exceção: a origem só tem o MÉTODO `Charge.DaysOverdue()`,
// e método não é serializado. O atraso é derivado de `due_date` + `status` com
// a mesma régua do domínio; se um dia a origem passar a mandar `days_overdue`,
// o valor dela vence a derivação (ver portalChargeDaysOverdue).
//
// Campos que o portal não deve ver (payments, reminders_sent, applied_event_ids,
// tenant_id, …) não são copiados: o DTO é a allowlist do que vai para o cliente.
func mapPortalCharges(charges []*clients.Charge, now time.Time) []*portal.Charge {
	return mapPortalChargesInLocation(charges, now, timeutil.Location())
}

func mapPortalChargesInLocation(charges []*clients.Charge, now time.Time, loc *time.Location) []*portal.Charge {
	if loc == nil {
		loc = timeutil.Location()
	}
	out := make([]*portal.Charge, 0, len(charges))
	for _, c := range charges {
		if c == nil {
			continue
		}
		paymentURL := sanitizePortalPaymentURL(c.PaymentURL)
		expired := c.PaymentExpiresAt != nil && !c.PaymentExpiresAt.IsZero() && c.PaymentExpiresAt.Before(now)
		switch c.Status {
		case "PAID", "CANCELLED", "REVERSED":
			paymentURL = ""
		}
		if c.StalePaymentLink || c.PaymentLinkState == "stale" || c.PaymentLinkState == "updating" || expired {
			paymentURL = ""
		}
		remCents := c.RemainingAmountCents
		if c.Status == "PAID" || c.Status == "CANCELLED" || c.Status == "REVERSED" {
			remCents = 0
		} else if remCents == 0 && (c.Status == "PENDING" || c.Status == "OVERDUE" || c.Status == "PARTIALLY_PAID") {
			total := c.TotalAmount
			if total <= 0 {
				total = c.Amount
			}
			paid := 0.0
			if c.PaidAmount != nil {
				paid = *c.PaidAmount
			}
			if diff := total - paid; diff > 0 {
				remCents = int64(diff*100 + 0.5)
			}
		}
		receiptURL := strings.TrimSpace(c.PSPReceiptURL)
		if receiptURL != "" && !strings.HasPrefix(strings.ToLower(receiptURL), "https://") {
			receiptURL = ""
		}
		out = append(out, &portal.Charge{
			ID:                     c.ID,
			Description:            c.Description,
			DueDate:                c.DueDate,
			Amount:                 c.Amount,
			LateFee:                c.LateFee,
			Interest:               c.Interest,
			Discount:               c.Discount,
			TotalAmount:            c.TotalAmount,
			PaidAmount:             c.PaidAmount,
			RemainingAmountCents:   remCents,
			PaymentSource:          c.PaymentSource,
			PaymentProvider:        c.PaymentProvider,
			PSPReceiptURL:          receiptURL,
			DaysOverdue:            portalChargeDaysOverdueInLocation(c, now, loc),
			Status:                 c.Status,
			PaymentURL:             paymentURL,
			PaymentExpiresAt:       c.PaymentExpiresAt,
			StalePaymentLink:       c.StalePaymentLink,
			PaymentLinkState:       c.PaymentLinkState,
			EnabledMethods:         c.EnabledMethods,
			AgencyName:             c.AgencyName,
			LinkReissueRequestedAt: c.LinkReissueRequestedAt,
			PaidAt:                 c.PaidAt,
			ReferenceMonth:         c.ReferenceMonth,
		})
	}
	return out
}

func sanitizePortalPaymentURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || parsed.User != nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme == "https" {
		return trimmed
	}
	if scheme == "http" && !config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
		host := strings.ToLower(parsed.Hostname())
		if host == "localhost" || host == "127.0.0.1" {
			return trimmed
		}
	}
	return ""
}

// portalChargeDaysOverdue espelha `charge.Charge.DaysOverdue()` usando dias civis
// no fuso do tenant (evita virar atrasado entre 21h e 23h59 BRT).
func portalChargeDaysOverdue(c *clients.Charge, now time.Time) int {
	return portalChargeDaysOverdueInLocation(c, now, timeutil.Location())
}

func portalChargeDaysOverdueInLocation(c *clients.Charge, now time.Time, loc *time.Location) int {
	if c.DaysOverdue > 0 {
		return c.DaysOverdue
	}
	switch c.Status {
	case "PENDING", "OVERDUE", "PARTIALLY_PAID":
	default:
		return 0
	}
	if c.DueDate.IsZero() {
		return 0
	}
	if loc == nil {
		loc = timeutil.Location()
	}
	dueLocal := c.DueDate.In(loc)
	nowLocal := now.In(loc)
	dueDay := time.Date(dueLocal.Year(), dueLocal.Month(), dueLocal.Day(), 0, 0, 0, 0, time.UTC)
	today := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, time.UTC)
	if !today.After(dueDay) {
		return 0
	}
	return int(today.Sub(dueDay).Hours() / 24)
}

func (s *DealService) ListMyDealFavorites(ctx context.Context, accountID, email, dealID string) ([]string, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	var out []string
	for _, f := range d.Favorites {
		if f.AccountID == accountID {
			out = append(out, f.PropertyID)
		}
	}
	return out, nil
}

func (s *DealService) AddMyDealFavorite(ctx context.Context, accountID, email, dealID, propertyID string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(propertyID) == "" {
		return nil, errors.New("property_id is required")
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	for _, f := range d.Favorites {
		if f.AccountID == accountID && f.PropertyID == propertyID {
			return d, nil
		}
	}

	d.Favorites = append(d.Favorites, deal.Favorite{
		PropertyID: propertyID,
		AccountID:  accountID,
		CreatedAt:  time.Now(),
	})
	if err := s.portal().Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) RemoveMyDealFavorite(ctx context.Context, accountID, email, dealID, propertyID string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(propertyID) == "" {
		return nil, errors.New("property_id is required")
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	var filtered []deal.Favorite
	for _, f := range d.Favorites {
		if f.AccountID == accountID && f.PropertyID == propertyID {
			continue
		}
		filtered = append(filtered, f)
	}
	d.Favorites = filtered
	if err := s.portal().Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}

func (s *DealService) SearchMyDealProperties(ctx context.Context, accountID, email, dealID string, params repository.SearchParams) ([]*portal.PropertySummary, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if s.propertyRepo == nil {
		return nil, errors.New("property repository not configured")
	}

	if params.Limit <= 0 {
		params.Limit = 20
	}

	if svcRepo, ok := s.propertyRepo.(interface {
		SearchService(context.Context, string, deal.Type, repository.SearchParams) ([]*portal.PropertySummary, error)
	}); ok {
		return svcRepo.SearchService(ctx, foundDeal.TenantID, foundDeal.Type, params)
	}
	return s.propertyRepo.Search(ctx, foundDeal.TenantID, foundDeal.Type, params)
}

func (s *DealService) GetMyDealMaintenanceTickets(ctx context.Context, accountID, email, dealID string) ([]*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if my := callerDealParty(foundDeal, accountID, email); my != nil && my.Role == deal.PartyRoleWitness {
		return nil, ErrPortalAccessDenied
	}

	// A3: o tenant do próprio negócio acompanha a chamada interna.
	tickets, err := s.opsClient.ListMaintenanceTicketsByProperty(ctx, foundDeal.TenantID, foundDeal.PropertyID)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrPortalUpstreamUnavailable, err)
	}

	out := make([]*portal.MaintenanceTicket, 0, len(tickets))
	for _, t := range tickets {
		if t == nil {
			continue
		}
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", foundDeal.TenantID, "maintenance/"+foundDeal.ID+"/", t.Attachments)
		if err != nil {
			return nil, err
		}
		out = append(out, &portal.MaintenanceTicket{
			ID:            t.ID,
			Type:          t.Type,
			Category:      t.Category,
			Status:        t.Status,
			Priority:      t.Priority,
			Description:   t.Description,
			Attachments:   attachments,
			PropertyTitle: t.PropertyTitle,
			CreatedAt:     t.CreatedAt,
			CompletedAt:   t.CompletedAt,
		})
	}
	return out, nil
}

func (s *DealService) CreateMyDealMaintenanceTicket(ctx context.Context, accountID, email, name, dealID string, req portal.CreateMaintenanceTicketRequest) (*portal.MaintenanceTicket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if my := callerDealParty(foundDeal, accountID, email); my != nil && my.Role == deal.PartyRoleWitness {
		return nil, ErrPortalAccessDenied
	}

	if strings.TrimSpace(req.Description) == "" {
		return nil, errors.New("description is required")
	}
	if err := validatePortalAttachmentKeys(foundDeal.TenantID, "maintenance", foundDeal.ID, req.Attachments); err != nil {
		return nil, err
	}

	clientReq := clients.CreateMaintenanceTicketRequest{
		TenantID:      foundDeal.TenantID,
		Type:          strings.TrimSpace(req.Type),
		Category:      strings.TrimSpace(req.Category),
		PropertyID:    foundDeal.PropertyID,
		PropertyTitle: "",
		Requester:     name,
		Status:        "Em Análise",
		Priority:      strings.TrimSpace(req.Priority),
		Description:   strings.TrimSpace(req.Description),
		Attachments:   req.Attachments,
	}

	if clientReq.Type == "" {
		clientReq.Type = "Manutenção"
	}
	if clientReq.Category == "" {
		clientReq.Category = "Geral"
	}
	if clientReq.Priority == "" {
		clientReq.Priority = "Media"
	}
	if strings.TrimSpace(name) == "" {
		clientReq.Requester = email
	}

	ticket, err := s.opsClient.CreateMaintenanceTicket(ctx, clientReq)
	if err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := ClientTicketCreatedEvent{
			TicketID:          ticket.ID,
			DealID:            foundDeal.ID,
			TenantID:          foundDeal.TenantID,
			PropertyID:        foundDeal.PropertyID,
			CustomerAccountID: accountID,
			Priority:          ticket.Priority,
			Category:          ticket.Category,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.ticket.created event for ticket=%s: %v", ticket.ID, err)
		}
	}

	attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", foundDeal.TenantID, "maintenance/"+foundDeal.ID+"/", ticket.Attachments)
	if err != nil {
		return nil, err
	}
	return &portal.MaintenanceTicket{
		ID:            ticket.ID,
		Type:          ticket.Type,
		Category:      ticket.Category,
		Status:        ticket.Status,
		Priority:      ticket.Priority,
		Description:   ticket.Description,
		Attachments:   attachments,
		PropertyTitle: ticket.PropertyTitle,
		CreatedAt:     ticket.CreatedAt,
		CompletedAt:   ticket.CompletedAt,
	}, nil
}

func validatePortalAttachmentKeys(tenantID, scope, resourceID string, keys []string) error {
	if len(keys) == 0 {
		return nil
	}
	prefix := fmt.Sprintf("%s/%s/%s/", tenantID, scope, resourceID)
	for _, raw := range keys {
		k := strings.TrimSpace(raw)
		if k == "" {
			continue
		}
		if strings.Contains(k, "://") || strings.HasPrefix(k, "/") || strings.Contains(k, "..") || !strings.HasPrefix(k, prefix) {
			return fmt.Errorf("%w: invalid attachment storage key", ErrPortalAccessDenied)
		}
	}
	return nil
}

func (s *DealService) presignAttachmentKeys(ctx context.Context, bucket, tenantID, scopedSubPrefix string, keys []string) ([]string, error) {
	if len(keys) == 0 {
		return nil, nil
	}
	if s.storage == nil {
		return keys, nil
	}
	expectedPrefix := ""
	if strings.TrimSpace(tenantID) != "" {
		expectedPrefix = strings.TrimSpace(tenantID) + "/" + strings.TrimPrefix(strings.TrimSpace(scopedSubPrefix), "/")
	}
	out := make([]string, 0, len(keys))
	for _, k := range keys {
		k = strings.TrimSpace(k)
		if k == "" {
			continue
		}
		if legacyKey, ok := storage.ExtractUploadObjectKey(bucket, k); ok {
			k = legacyKey
		} else if strings.Contains(k, "://") || strings.HasPrefix(k, "/") {
			// Preserve already resolved/external URLs. Only storage keys should
			// be sent to the provider's signing endpoint.
			out = append(out, k)
			continue
		}
		if strings.Contains(k, "..") || expectedPrefix == "" || !strings.HasPrefix(k, expectedPrefix) {
			log.Printf("WARN: skipped presigning attachment key outside expected scope prefix=%s", expectedPrefix)
			continue
		}
		url, err := s.storage.GetPresignedURL(ctx, bucket, k, presignedURLTTL)
		if err != nil {
			return nil, err
		}
		out = append(out, url)
	}
	return out, nil
}

func (s *DealService) presignTicketCommentAttachments(ctx context.Context, t *clients.Ticket) error {
	if t == nil || len(t.Comments) == 0 {
		return nil
	}
	subPrefix := "tickets/" + t.ID + "/"
	for i := range t.Comments {
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", t.TenantID, subPrefix, t.Comments[i].Attachments)
		if err != nil {
			return err
		}
		t.Comments[i].Attachments = attachments
	}
	return nil
}

func (s *DealService) GetMyDealTickets(ctx context.Context, accountID, email, dealID string) ([]*clients.Ticket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	tickets, err := s.opsClient.ListTicketsByRequester(ctx, foundDeal.TenantID, accountID)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrPortalUpstreamUnavailable, err)
	}

	filtered := []*clients.Ticket{}
	for _, t := range tickets {
		if t != nil && t.DealID == foundDeal.ID {
			// Privacy guard idem GetMyTicket: striping notas internas antes
			// de presignar attachments (evita gerar URL de anexo interno).
			t.Comments = filterPublicTicketComments(t.Comments)
			if err := s.presignTicketCommentAttachments(ctx, t); err != nil {
				return nil, err
			}
			filtered = append(filtered, t)
		}
	}
	return filtered, nil
}

func (s *DealService) CreateMyDealTicket(ctx context.Context, accountID, email, name, dealID string, req portal.CreateTicketRequest) (*clients.Ticket, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Subject) == "" {
		return nil, errors.New("subject is required")
	}
	if strings.TrimSpace(req.Description) == "" {
		return nil, errors.New("description is required")
	}

	tType := strings.TrimSpace(req.Type)
	if tType == "" {
		tType = "support"
	}
	category := strings.TrimSpace(req.Category)
	if category == "" {
		category = "general"
	}
	priority := strings.TrimSpace(req.Priority)
	if priority == "" {
		priority = "medium"
	}

	t, err := s.opsClient.CreateTicket(ctx, foundDeal.TenantID, clients.CreateTicketRequest{
		DealID:             foundDeal.ID,
		PropertyID:         foundDeal.PropertyID,
		Type:               tType,
		Category:           category,
		Subject:            strings.TrimSpace(req.Subject),
		Description:        strings.TrimSpace(req.Description),
		Priority:           priority,
		RequesterAccountID: accountID,
		RequesterName:      name,
		RequesterEmail:     email,
	})
	if err != nil {
		return nil, err
	}
	return t, nil
}

func (s *DealService) GetMyTicket(ctx context.Context, accountID, email, ticketID string) (*clients.Ticket, error) {
	deals, err := s.portal().FindBySignerIdentity(ctx, accountID, email)
	if err != nil {
		return nil, err
	}

	seen := map[string]bool{}
	for _, d := range deals {
		if d == nil || d.TenantID == "" {
			continue
		}
		if seen[d.TenantID] {
			continue
		}
		seen[d.TenantID] = true
		t, err := s.opsClient.GetTicketByID(ctx, d.TenantID, ticketID)
		if err != nil {
			continue
		}
		if t != nil && accountID != "" && strings.TrimSpace(t.RequesterAccountID) != "" && t.RequesterAccountID == accountID {
			// Privacy guard: o portal cliente nunca deve enxergar notas
			// internas (operadores comentam questões privadas — ex.: "ligar
			// para o jurídico antes de responder"). Stripamos antes de
			// presignar attachments para evitar gerar URLs de arquivos
			// anexados em notas internas.
			t.Comments = filterPublicTicketComments(t.Comments)
			if err := s.presignTicketCommentAttachments(ctx, t); err != nil {
				return nil, err
			}
			return t, nil
		}
	}
	return nil, ErrPortalTicketAccessDenied
}

// filterPublicTicketComments retorna apenas comentários com visibilidade
// pública (ou vazia, considerada pública por backward-compat com comentários
// legacy criados antes da feature). Usado pelas rotas /client-portal/* para
// nunca vazar notas internas do operador para o requester.
func filterPublicTicketComments(comments []clients.TicketComment) []clients.TicketComment {
	out := make([]clients.TicketComment, 0, len(comments))
	for _, c := range comments {
		// Vazio = legacy = public (preserva comentários antigos)
		if c.Visibility == "" || c.Visibility == "public" {
			out = append(out, c)
		}
	}
	return out
}

func (s *DealService) AddMyTicketComment(ctx context.Context, accountID, email, name, ticketID string, req portal.AddTicketCommentRequest) (*clients.TicketComment, error) {
	t, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Content) == "" {
		return nil, errors.New("content is required")
	}
	if err := validatePortalAttachmentKeys(t.TenantID, "tickets", t.ID, req.Attachments); err != nil {
		return nil, err
	}

	comment, err := s.opsClient.AddTicketComment(ctx, t.TenantID, t.ID, clients.AddTicketCommentRequest{
		AuthorID:   accountID,
		AuthorName: name,
		AuthorType: "client",
		// Forçamos "public" — o portal cliente nunca pode marcar uma nota
		// como interna, mesmo se o frontend tentar enviar visibility=internal.
		Visibility:  "public",
		Content:     strings.TrimSpace(req.Content),
		Attachments: req.Attachments,
		// Issue #453: idempotency token propaga do portal para o ops.
		// Frontend gera UUID v4 por clique no botão "Enviar"; retry de
		// rede com o mesmo crid retorna o existing em vez de duplicar.
		ClientRequestID: strings.TrimSpace(req.ClientRequestID),
	})
	if err != nil {
		return nil, err
	}
	if comment != nil {
		attachments, err := s.presignAttachmentKeys(ctx, "toca-documents", t.TenantID, "tickets/"+t.ID+"/", comment.Attachments)
		if err != nil {
			return nil, err
		}
		comment.Attachments = attachments
	}
	return comment, nil
}

func (s *DealService) CreateMyDealAppointment(ctx context.Context, accountID, email, name, dealID string, req portal.CreateAppointmentRequest) (*clients.Appointment, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Date) == "" || strings.TrimSpace(req.Time) == "" || strings.TrimSpace(req.EndTime) == "" {
		return nil, fmt.Errorf("%w: date, time and end_time are required", clients.ErrCalendarInvalid)
	}
	startClock, startErr := time.Parse("15:04", strings.TrimSpace(req.Time))
	endClock, endErr := time.Parse("15:04", strings.TrimSpace(req.EndTime))
	if startErr != nil || endErr != nil {
		return nil, fmt.Errorf("%w: invalid time format (expected HH:MM)", clients.ErrCalendarInvalid)
	}
	if !endClock.After(startClock) {
		return nil, fmt.Errorf("%w: end_time must be after time", clients.ErrCalendarInvalid)
	}
	// Fuso configurado pela imobiliária (Configurações → "Fuso horário"): a
	// data/hora do agendamento é um dia civil local, não UTC.
	location := timeutil.LocationForTenant(ctx, foundDeal.TenantID)
	start, err := time.ParseInLocation("2006-01-02 15:04", req.Date+" "+req.Time, location)
	if err != nil || !start.After(time.Now()) {
		return nil, clients.ErrCalendarInvalid
	}

	normalizeAppointmentType := func(raw string) string {
		v := strings.TrimSpace(raw)
		if v == "" {
			return ""
		}
		switch strings.ToUpper(v) {
		case "VISIT", "VISITA":
			return "Visita"
		case "MEETING", "REUNIAO", "REUNIÃO":
			return "Reuniao"
		case "INSPECTION", "VISTORIA":
			return "Vistoria"
		case "SIGNATURE", "ASSINATURA":
			return "Assinatura"
		case "CALL", "LIGACAO", "LIGAÇÃO":
			return "Ligacao"
		case "REMINDER", "LEMBRETE":
			return "Lembrete"
		case "OTHER", "OUTRO":
			return "Outro"
		default:
			return v
		}
	}

	formatPropertyLabel := func(p *portal.PropertySummary) string {
		if p == nil {
			return ""
		}
		parts := make([]string, 0, 3)
		title := strings.TrimSpace(p.Title)
		if title != "" {
			parts = append(parts, title)
		}
		address := strings.TrimSpace(p.Address)
		if address != "" {
			parts = append(parts, address)
		}
		location := make([]string, 0, 3)
		if strings.TrimSpace(p.Neighborhood) != "" {
			location = append(location, strings.TrimSpace(p.Neighborhood))
		}
		if strings.TrimSpace(p.City) != "" {
			location = append(location, strings.TrimSpace(p.City))
		}
		if strings.TrimSpace(p.State) != "" {
			location = append(location, strings.TrimSpace(p.State))
		}
		if len(location) > 0 {
			parts = append(parts, strings.Join(location, ", "))
		}
		return strings.Join(parts, " · ")
	}

	tenantID, err := domain.NewTenantID(foundDeal.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", foundDeal.ID, err)
	}

	propertyID := foundDeal.PropertyID
	if req.PropertyID != "" {
		propertyID = req.PropertyID
	}
	propertyLabel := ""
	if req.PropertyID != "" && req.PropertyID != foundDeal.PropertyID && s.propertyRepo == nil {
		return nil, errors.New("property lookup unavailable")
	}
	if s.propertyRepo != nil && propertyID != "" {
		var (
			summary *portal.PropertySummary
			err     error
		)
		if svcRepo, ok := s.propertyRepo.(interface {
			GetSummaryByIDService(context.Context, string, string, deal.Type) (*portal.PropertySummary, error)
		}); ok {
			summary, err = svcRepo.GetSummaryByIDService(ctx, foundDeal.TenantID, propertyID, foundDeal.Type)
		} else {
			summary, err = s.propertyRepo.GetSummaryByID(ctx, foundDeal.TenantID, propertyID, foundDeal.Type)
		}
		if req.PropertyID != "" && req.PropertyID != foundDeal.PropertyID && (err != nil || summary == nil) {
			return nil, errors.New("property not found")
		}
		if err == nil && summary != nil {
			propertyLabel = formatPropertyLabel(summary)
		}
	}

	apptLeadID := ""
	if my := callerDealParty(foundDeal, accountID, email); my != nil {
		apptLeadID = my.LeadID
		if apptLeadID == "" && isPrimaryCustomerRole(my.Role) {
			apptLeadID = foundDeal.CustomerID
		}
	}
	clientReq := clients.CreateAppointmentRequest{
		TenantID:          tenantID,
		Title:             strings.TrimSpace(req.Title),
		Date:              strings.TrimSpace(req.Date),
		Time:              strings.TrimSpace(req.Time),
		EndTime:           strings.TrimSpace(req.EndTime),
		Type:              normalizeAppointmentType(req.Type),
		Priority:          "Media",
		Client:            strings.TrimSpace(name),
		LeadID:            apptLeadID,
		CustomerAccountID: accountID,
		DealID:            foundDeal.ID,
		PropertyID:        propertyID,
		Property:          propertyLabel,
		Agent:             "Portal",
		AgentID:           foundDeal.BrokerID,
		Status:            "Pendente",
		Description:       strings.TrimSpace(req.Description),
	}

	if clientReq.Title == "" {
		clientReq.Title = "Visita"
	}
	if clientReq.Type == "" {
		clientReq.Type = "Visita"
	}
	if clientReq.Client == "" {
		clientReq.Client = email
	}

	appt, err := s.calendarClient.CreateAppointment(ctx, clientReq)
	if err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		evt := ClientAppointmentRequestedEvent{
			AppointmentID:     appt.ID,
			DealID:            foundDeal.ID,
			TenantID:          foundDeal.TenantID,
			Date:              clientReq.Date,
			PropertyID:        propertyID,
			CustomerAccountID: accountID,
			BrokerID:          foundDeal.BrokerID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.appointment.requested event for appointment=%s: %v", appt.ID, err)
		}
	}

	return appt, nil
}

// SetRecommendedProperty registra o imóvel recomendado pelo corretor ao cliente.
func (s *DealService) SetRecommendedProperty(ctx context.Context, tenantID, dealID, propertyID, brokerID string) error {
	d, err := s.GetByID(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("deal not found")
	}
	d.RecommendedPropertyID = propertyID
	d.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, d); err != nil {
		return err
	}

	// Beta de e-mail transacional (F3): publica a recomendação para o
	// toca-comm notificar as partes (in-app + e-mail "Sugestão do seu
	// corretor"). Snapshot vem do resumo do imóvel; falha de publicação não
	// desfaz a recomendação gravada.
	if s.eventBus != nil {
		payload := contracts.RecommendedPropertyEventPayload{
			TenantID:   tenantID,
			DealID:     dealID,
			PropertyID: propertyID,
			BrokerID:   brokerID,
			Timestamp:  contracts.RecommendedPropertyTimestamp(time.Now()),
		}
		accounts := []string{}
		for _, p := range d.Parties {
			if (p.Role == deal.PartyRoleBuyer || p.Role == deal.PartyRoleTenant) && strings.TrimSpace(p.AccountID) != "" {
				accounts = append(accounts, p.AccountID)
			}
		}
		payload.CustomerAccountIDs = accounts
		if s.propertyRepo != nil {
			if summary, serr := s.propertyRepo.GetSummaryByID(ctx, tenantID, propertyID, d.Type); serr == nil && summary != nil {
				payload.Title = summary.Title
				payload.Neighborhood = summary.Neighborhood
				payload.City = summary.City
				payload.State = summary.State
				payload.ListingType = summary.ListingType
				payload.ImageURL = summary.ImageURL
				if d.Type == deal.TypeRent {
					payload.RentPrice = summary.Price
				} else {
					payload.SalePrice = summary.Price
				}
			}
		}
		evt := contracts.DealRecommendedPropertyEvent{Data: payload}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue deal.recommended_property_set for deal=%s: %v", dealID, err)
		}
	}
	return nil
}

// CreateDealAppointment agenda uma visita pelo operador/corretor para um
// negócio (o cliente acompanha no portal). Reusa o agendamento de calendário.
func (s *DealService) CreateDealAppointment(ctx context.Context, tenantID, dealID string, req portal.CreateAppointmentRequest) (*clients.Appointment, error) {
	d, err := s.repo.GetByID(ctx, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("deal not found")
	}
	if strings.TrimSpace(req.Date) == "" || strings.TrimSpace(req.Time) == "" || strings.TrimSpace(req.EndTime) == "" {
		return nil, fmt.Errorf("%w: date, time and end_time are required", clients.ErrCalendarInvalid)
	}
	startClock, startErr := time.Parse("15:04", strings.TrimSpace(req.Time))
	endClock, endErr := time.Parse("15:04", strings.TrimSpace(req.EndTime))
	if startErr != nil || endErr != nil {
		return nil, fmt.Errorf("%w: invalid time format (expected HH:MM)", clients.ErrCalendarInvalid)
	}
	if !endClock.After(startClock) {
		return nil, fmt.Errorf("%w: end_time must be after time", clients.ErrCalendarInvalid)
	}
	normalizeType := func(raw string) string {
		switch strings.ToUpper(strings.TrimSpace(raw)) {
		case "VISIT", "VISITA":
			return "Visita"
		case "MEETING", "REUNIAO", "REUNIÃO":
			return "Reuniao"
		case "INSPECTION", "VISTORIA":
			return "Vistoria"
		case "SIGNATURE", "ASSINATURA":
			return "Assinatura"
		case "CALL", "LIGACAO", "LIGAÇÃO":
			return "Ligacao"
		default:
			return "Outro"
		}
	}
	tid, err := domain.NewTenantID(d.TenantID)
	if err != nil {
		return nil, fmt.Errorf("deal %s has invalid tenant_id: %w", d.ID, err)
	}
	propertyLabel := ""
	if s.propertyRepo != nil && d.PropertyID != "" {
		if summary, perr := s.propertyRepo.GetSummaryByID(ctx, d.TenantID, d.PropertyID, d.Type); perr == nil && summary != nil {
			propertyLabel = fmt.Sprintf("%s · %s", summary.Title, summary.Address)
		}
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = "Visita"
	}
	apptType := normalizeType(req.Type)
	if apptType == "Outro" && title != "" {
		apptType = title
	}
	// Resolve o nome do cliente (comprador/inquilino) a partir das partes do negócio.
	customerName := ""
	for _, p := range d.Parties {
		if p.Role == deal.PartyRoleBuyer || p.Role == deal.PartyRoleTenant {
			customerName = p.Name
			break
		}
	}
	clientReq := clients.CreateAppointmentRequest{
		TenantID:    tid,
		Title:       title,
		Date:        strings.TrimSpace(req.Date),
		Time:        strings.TrimSpace(req.Time),
		EndTime:     strings.TrimSpace(req.EndTime),
		Type:        apptType,
		Priority:    "Media",
		Client:      customerName,
		LeadID:      d.CustomerID,
		DealID:      d.ID,
		PropertyID:  d.PropertyID,
		Property:    propertyLabel,
		Agent:       "Operador",
		AgentID:     d.BrokerID,
		Status:      "Agendado",
		Description: strings.TrimSpace(req.Description),
	}
	return s.calendarClient.CreateAppointment(ctx, clientReq)
}

// ErrInvalidUploadMetadata indicates an invalid/unsafe filename, MIME type,
// or size supplied by the caller during checklist upload or completion.
var ErrInvalidUploadMetadata = errors.New("invalid upload metadata")

func validateChecklistUploadMetadata(filename, contentType string, size int64) error {
	if err := requireUploadSize(size); err != nil {
		return err
	}
	if err := storage.ValidatePortalChecklistMetadata("toca-documents", filename, contentType, size); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidUploadMetadata, err)
	}
	return nil
}

func (s *DealService) UploadMyChecklistItem(ctx context.Context, accountID, email, name, dealID, itemID, filename, contentType string, size int64, content io.Reader) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}
	expectedUpdatedAt := d.UpdatedAt

	if _, err := authorizePortalChecklistItem(d, accountID, email, itemID); err != nil {
		return nil, err
	}

	uploadedBy := strings.TrimSpace(name)
	if uploadedBy == "" {
		uploadedBy = email
	}

	fileURL := ""
	var finalStorageKey string
	if content == nil {
		return nil, fmt.Errorf("%w: file is required", ErrInvalidUploadMetadata)
	}
	if content != nil {
		// Check size ceiling before MIME metadata so oversized uploads still map to 413.
		if err := validateChecklistUploadMetadata(filename, contentType, size); err != nil {
			return nil, err
		}
		if s.storage == nil {
			return nil, errors.New("storage service not configured")
		}
		ext := filepath.Ext(filename)
		base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))
		storageKey := fmt.Sprintf("%s/checklist/%s/%s_%s%s", d.TenantID, d.ID, uuid.New().String()[:8], base, ext)

		// P1-13: o upload do portal passa pelo MESMO antivírus do funil de
		// documentos (fail-closed). Spool em memória: o stream do multipart
		// não é seekable e o scanner + storage precisam dos mesmos bytes.
		if s.virusScanner == nil {
			return nil, fmt.Errorf("%w: virus scanner not configured for uploads", virusscan.ErrScannerUnavailable)
		}
		spooled, err := io.ReadAll(io.LimitReader(content, virusscan.MaxUploadBytes+1))
		if err != nil {
			return nil, fmt.Errorf("failed to read upload stream: %w", err)
		}
		if err := requireUploadSize(int64(len(spooled))); err != nil {
			return nil, err
		}
		if len(spooled) == 0 {
			return nil, fmt.Errorf("%w: empty file", ErrInvalidUploadMetadata)
		}
		if err := storage.RejectDangerousPayload(filename, spooled); err != nil {
			return nil, fmt.Errorf("%w: %v", ErrInvalidUploadMetadata, err)
		}
		if _, err := s.virusScanner.Scan(ctx, bytes.NewReader(spooled)); err != nil {
			if errors.Is(err, virusscan.ErrVirusFound) {
				audit.Record(ctx, audit.Entry{
					Action:     "document.virus_rejected",
					EntityType: "deal",
					EntityID:   d.ID,
					Metadata: map[string]any{
						"filename": filename,
						"error":    err.Error(),
						"tenant":   d.TenantID,
					},
				})
			}
			return nil, fmt.Errorf("virus scan failed for %s: %w", filename, err)
		}
		url, err := s.storage.Upload(ctx, "toca-documents", storageKey, contentType, bytes.NewReader(spooled))
		if err != nil {
			return nil, err
		}
		fileURL = url
		finalStorageKey = storageKey
	}

	now := time.Now()
	found := false
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			d.Checklist[i].Status = deal.ChecklistUploaded
			d.Checklist[i].RejectionReason = ""
			d.Checklist[i].UploadedAt = &now

			// Always set StorageKey when uploading
			if finalStorageKey != "" {
				d.Checklist[i].StorageKey = finalStorageKey
				d.Checklist[i].FileName = filename
				d.Checklist[i].ContentType = contentType
				d.Checklist[i].FileSize = size
				d.Checklist[i].UploadedBy = uploadedBy

				// Set FileURL dynamically (it might be empty on private S3)
				// We'll expose it directly via client portal endpoint
				d.Checklist[i].FileURL = fmt.Sprintf("/api/v1/client-portal/deals/%s/checklist/%s/download", d.ID, itemID)
			} else if fileURL != "" {
				d.Checklist[i].FileURL = fileURL
			}

			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("checklist item not found")
	}

	d.AddHistory(d.Status, accountID, "Documento enviado pelo portal do cliente")
	if err := s.portal().UpdateIfUnchanged(ctx, d, expectedUpdatedAt); err != nil {
		return nil, err
	}

	// Espelha o arquivo no painel de documentos da imobiliária (o upload vive
	// no metadata do negócio; o painel lê deal.documents).
	if item := d.ChecklistItemByID(itemID); item != nil {
		s.mirrorChecklistDocument(ctx, d, item, uploadedBy)
	}

	audit.Record(ctx, audit.Entry{
		Action:     "checklist.uploaded",
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		After:      map[string]any{"status": string(deal.ChecklistUploaded)},
		Metadata: map[string]any{
			"deal_id":      d.ID,
			"file_name":    filename,
			"content_type": contentType,
			"file_size":    size,
			"source":       "client_portal",
			"uploaded_by":  uploadedBy,
		},
	})

	if s.eventBus != nil {
		evt := ClientDocumentUploadedEvent{
			DealID:            d.ID,
			ItemID:            itemID,
			FileName:          filename,
			TenantID:          d.TenantID,
			CustomerAccountID: accountID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.document.uploaded event for deal=%s item=%s: %v", d.ID, itemID, err)
		}
	}

	return d, nil
}

// formSubmissionValues monta o snapshot apenas com os campos pedidos no item,
// usando os valores que o cliente enviou (não o valor posterior da party).
func formSubmissionValues(
	requested []deal.ChecklistRequestedField,
	name, document, birthDate, phone string,
	customFields map[string]string,
) map[string]string {
	values := make(map[string]string, len(requested))
	for _, field := range requested {
		key := strings.TrimSpace(field.Key)
		if key == "" {
			continue
		}
		switch key {
		case "full_name":
			values[key] = strings.TrimSpace(name)
		case "cpf":
			values[key] = strings.TrimSpace(document)
		case "birth_date":
			values[key] = strings.TrimSpace(birthDate)
		case "phone":
			values[key] = strings.TrimSpace(phone)
		default:
			values[key] = strings.TrimSpace(customFields[key])
		}
	}
	return values
}

func (s *DealService) UpdateMyChecklistPartyFields(ctx context.Context, accountID, email, dealID, itemID string, name string, document string, birthDate string, phone string, customFields map[string]string) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	expectedUpdatedAt := d.UpdatedAt

	resolveMyPartyID := func() string {
		if accountID != "" {
			for i := range d.Parties {
				if d.Parties[i].AccountID == accountID {
					return d.Parties[i].ID
				}
			}
		}
		if email != "" {
			for i := range d.Parties {
				if strings.EqualFold(d.Parties[i].Email, email) {
					return d.Parties[i].ID
				}
			}
		}
		if accountID != "" || email != "" {
			for _, s := range d.Signers {
				if accountID != "" && s.AccountID == accountID {
					return s.ID
				}
				if email != "" && strings.EqualFold(s.Email, email) {
					return s.ID
				}
			}
		}
		return ""
	}

	myPartyID := resolveMyPartyID()
	if myPartyID == "" {
		return nil, errors.New("party not found or access denied")
	}

	var item *deal.ChecklistItem
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			item = &d.Checklist[i]
			break
		}
	}
	if item == nil {
		return nil, errors.New("checklist item not found")
	}
	targetPartyID := item.PartyID
	isAllowed := targetPartyID != "" && targetPartyID == myPartyID
	if !isAllowed && targetPartyID != "" {
		for i := range d.Parties {
			p := &d.Parties[i]
			if p.ID == targetPartyID && p.Representation != nil && p.Representation.RepresentativePartyID == myPartyID {
				isAllowed = true
				break
			}
		}
	}
	if !isAllowed {
		return nil, errors.New("access denied")
	}

	partyIdx := -1
	for i := range d.Parties {
		if d.Parties[i].ID == targetPartyID {
			partyIdx = i
			break
		}
	}
	if partyIdx == -1 {
		return nil, errors.New("party not found")
	}

	requestedSet := make(map[string]bool, len(item.RequestedFields))
	for _, f := range item.RequestedFields {
		switch strings.TrimSpace(f.Key) {
		case "":
			continue
		case "full_name":
			requestedSet["name"] = true
		case "cpf":
			requestedSet["document"] = true
		default:
			requestedSet[strings.TrimSpace(f.Key)] = true
		}
	}
	allowsField := func(partyKey string) bool {
		if len(requestedSet) == 0 {
			return false
		}
		return requestedSet[partyKey]
	}

	now := time.Now()
	markClient := func(key string) {
		if d.Parties[partyIdx].FieldProvenance == nil {
			d.Parties[partyIdx].FieldProvenance = map[string]deal.FieldProvenance{}
		}
		d.Parties[partyIdx].FieldProvenance[key] = deal.FieldProvenance{
			Source:    deal.ProvenanceClient,
			UpdatedAt: now,
		}
	}
	isValidated := func(key string) bool {
		if d.Parties[partyIdx].FieldProvenance == nil {
			return false
		}
		return d.Parties[partyIdx].FieldProvenance[key].Source == deal.ProvenanceValidated
	}
	applyPortalField := func(key, incoming string, dst *string) {
		trimmed := strings.TrimSpace(incoming)
		if trimmed == "" || !allowsField(key) || isValidated(key) {
			return
		}
		existing := strings.TrimSpace(*dst)
		// Só grava proveniência "client" quando a parte preencheu um campo antes
		// vazio ou alterou de fato o valor existente (ignora máscara de telefone/CPF).
		if existing == "" || !sameNormalizedFieldValue(key, trimmed, existing) {
			*dst = trimmed
			markClient(key)
		}
	}

	applyPortalField("name", name, &d.Parties[partyIdx].Name)
	applyPortalField("document", document, &d.Parties[partyIdx].Document)
	applyPortalField("birth_date", birthDate, &d.Parties[partyIdx].BirthDate)
	applyPortalField("phone", phone, &d.Parties[partyIdx].Phone)
	if len(customFields) > 0 {
		for k, v := range customFields {
			key := strings.TrimSpace(k)
			val := strings.TrimSpace(v)
			if key == "" || val == "" || !allowsField(key) || isValidated(key) {
				continue
			}
			if d.Parties[partyIdx].CustomFields == nil {
				d.Parties[partyIdx].CustomFields = map[string]string{}
			}
			existing := strings.TrimSpace(d.Parties[partyIdx].CustomFields[key])
			if existing == "" || !sameNormalizedFieldValue(key, val, existing) {
				d.Parties[partyIdx].CustomFields[key] = val
				markClient(key)
			}
		}
	}

	hasField := func(key string) bool {
		switch key {
		case "full_name":
			return strings.TrimSpace(d.Parties[partyIdx].Name) != ""
		case "cpf":
			return strings.TrimSpace(d.Parties[partyIdx].Document) != ""
		case "birth_date":
			return strings.TrimSpace(d.Parties[partyIdx].BirthDate) != ""
		case "phone":
			return strings.TrimSpace(d.Parties[partyIdx].Phone) != ""
		default:
			if d.Parties[partyIdx].CustomFields == nil {
				return false
			}
			return strings.TrimSpace(d.Parties[partyIdx].CustomFields[key]) != ""
		}
	}

	for _, f := range item.RequestedFields {
		if f.Required && strings.TrimSpace(f.Key) != "" && !hasField(strings.TrimSpace(f.Key)) {
			return nil, fmt.Errorf("field '%s' is required", f.Key)
		}
	}

	// Solicitações "apenas preenchimento" (request_mode = form) são
	// cumpridas com os campos preenchidos — sem anexo. Quando todos os
	// campos obrigatórios existirem na parte, o item vai para UPLOADED
	// para o operador aprovar/rejeitar como nos demais.
	if item.RequestMode == deal.RequestModeForm && (item.Status == deal.ChecklistPending || item.Status == deal.ChecklistRejected) {
		allFilled := true
		for _, f := range item.RequestedFields {
			key := strings.TrimSpace(f.Key)
			if f.Required && key != "" && !hasField(key) {
				allFilled = false
			}
		}
		if allFilled {
			item.Status = deal.ChecklistUploaded
			uploadedBy := email
			if accountID != "" {
				uploadedBy = "account:" + accountID
			}
			item.UploadedBy = uploadedBy
			item.UploadedAt = &now
			item.FileURL = "" // preenchimento puro — não há arquivo
			item.StorageKey = ""
			item.RejectionReason = ""
			item.FormSubmission = &deal.ChecklistFormSubmission{
				Values:          formSubmissionValues(item.RequestedFields, name, document, birthDate, phone, customFields),
				RequestedFields: append([]deal.ChecklistRequestedField(nil), item.RequestedFields...),
				SubmittedBy:     uploadedBy,
				SubmittedAt:     now,
			}
			d.AddHistory(d.Status, uploadedBy, "Checklist item submitted via form: "+item.Name)
		}
	}

	if err := s.portal().UpdateIfUnchanged(ctx, d, expectedUpdatedAt); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "party.fields_updated",
		EntityType: "ChecklistItem",
		EntityID:   itemID,
		Metadata: map[string]any{
			"deal_id":  d.ID,
			"party_id": myPartyID,
			"source":   "client_portal",
		},
	})

	return d, nil
}

type ChecklistItemUploadURL struct {
	UploadURL   string    `json:"upload_url"`
	Bucket      string    `json:"bucket"`
	StorageKey  string    `json:"storage_key"`
	ExpiresAt   time.Time `json:"expires_at"`
	ContentType string    `json:"content_type"`
	FileName    string    `json:"file_name"`
	FileSize    int64     `json:"file_size"`
}

type AttachmentUploadURL struct {
	UploadURL   string    `json:"upload_url"`
	Bucket      string    `json:"bucket"`
	StorageKey  string    `json:"storage_key"`
	ExpiresAt   time.Time `json:"expires_at"`
	ContentType string    `json:"content_type"`
	FileName    string    `json:"file_name"`
	FileSize    int64     `json:"file_size"`
}

type AttachmentUploadComplete struct {
	StorageKey string `json:"storage_key"`
}

func (s *DealService) GetMyDealMaintenanceAttachmentUploadURL(ctx context.Context, accountID, email, dealID, filename, contentType string, size int64) (*AttachmentUploadURL, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	if err := validateChecklistUploadMetadata(filename, contentType, size); err != nil {
		return nil, err
	}
	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/maintenance/%s/%s_%s%s", foundDeal.TenantID, foundDeal.ID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &AttachmentUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

func (s *DealService) CompleteMyDealMaintenanceAttachmentUpload(ctx context.Context, accountID, email, dealID, storageKey string) (*AttachmentUploadComplete, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}
	prefix := fmt.Sprintf("%s/maintenance/%s/", foundDeal.TenantID, foundDeal.ID)
	if strings.Contains(storageKey, "..") || !strings.HasPrefix(storageKey, prefix) {
		return nil, fmt.Errorf("%w: storage key does not belong to this deal", ErrPortalAccessDenied)
	}
	if err := s.scanStoredUpload(ctx, "toca-documents", storageKey, 0); err != nil {
		return nil, fmt.Errorf("virus scan failed for %s: %w", storageKey, err)
	}
	return &AttachmentUploadComplete{StorageKey: storageKey}, nil
}

func (s *DealService) GetMyTicketAttachmentUploadURL(ctx context.Context, accountID, email, ticketID, filename, contentType string, size int64) (*AttachmentUploadURL, error) {
	t, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	if err := validateChecklistUploadMetadata(filename, contentType, size); err != nil {
		return nil, err
	}
	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/tickets/%s/%s_%s%s", t.TenantID, ticketID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &AttachmentUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

func (s *DealService) CompleteMyTicketAttachmentUpload(ctx context.Context, accountID, email, ticketID, storageKey string) (*AttachmentUploadComplete, error) {
	t, err := s.GetMyTicket(ctx, accountID, email, ticketID)
	if err != nil {
		return nil, err
	}
	prefix := fmt.Sprintf("%s/tickets/%s/", t.TenantID, ticketID)
	if strings.Contains(storageKey, "..") || !strings.HasPrefix(storageKey, prefix) {
		return nil, fmt.Errorf("%w: storage key does not belong to this ticket", ErrPortalAccessDenied)
	}
	if err := s.scanStoredUpload(ctx, "toca-documents", storageKey, 0); err != nil {
		return nil, fmt.Errorf("virus scan failed for %s: %w", storageKey, err)
	}
	return &AttachmentUploadComplete{StorageKey: storageKey}, nil
}

func (s *DealService) GetMyChecklistItemUploadURL(ctx context.Context, accountID, email, dealID, itemID, filename, contentType string, size int64) (*ChecklistItemUploadURL, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	// O portal é cross-tenant e roda sem claims de tenant: a leitura precisa ser
	// a mesma do resto do portal (pool de serviço, autorizada pelo vínculo do
	// signatário). Com o repositório do pool de aplicação a RLS não devolvia a
	// linha e o /upload-url respondia 500 em vez de gerar a URL.
	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}

	if _, err := authorizePortalChecklistItem(d, accountID, email, itemID); err != nil {
		return nil, err
	}

	if err := validateChecklistUploadMetadata(filename, contentType, size); err != nil {
		return nil, err
	}

	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}

	ext := filepath.Ext(filename)
	base := storage.SanitizeFilenameBase(strings.TrimSuffix(filename, ext))

	bucket := "toca-documents"
	storageKey := fmt.Sprintf("%s/checklist/%s/%s_%s%s", d.TenantID, d.ID, uuid.New().String()[:8], base, ext)

	expiry := 15 * time.Minute
	uploadURL, err := s.storage.GetPresignedPutURL(ctx, bucket, storageKey, expiry)
	if err != nil {
		return nil, err
	}

	return &ChecklistItemUploadURL{
		UploadURL:   uploadURL,
		Bucket:      bucket,
		StorageKey:  storageKey,
		ExpiresAt:   time.Now().Add(expiry),
		ContentType: contentType,
		FileName:    filename,
		FileSize:    size,
	}, nil
}

// checklistStoragePrefix é o prefixo do objeto que o portal gera para o item.
// O storage_key chega do cliente no upload-complete: sem essa checagem um
// cliente poderia apontar o item para o arquivo de outro negócio.
func checklistStoragePrefix(tenantID, dealID string) string {
	return fmt.Sprintf("%s/checklist/%s/", tenantID, dealID)
}

// requireUploadSize recusa cedo (413) arquivo acima do teto do funil de upload,
// antes de ler o corpo inteiro para a memória.
func requireUploadSize(size int64) error {
	if size > virusscan.MaxUploadBytes {
		return fmt.Errorf("%w: %d bytes (limite %d)", virusscan.ErrFileTooLarge, size, virusscan.MaxUploadBytes)
	}
	return nil
}

type uploadSizeLimitReader struct {
	r        io.Reader
	n        int64
	max      int64
	exceeded bool
}

func (u *uploadSizeLimitReader) Read(p []byte) (int, error) {
	if u.n >= u.max {
		var one [1]byte
		k, err := u.r.Read(one[:])
		if k > 0 {
			u.exceeded = true
			u.n += int64(k)
			return 0, fmt.Errorf("%w: exceeded %d bytes", virusscan.ErrFileTooLarge, u.max)
		}
		if err != nil {
			return 0, err
		}
		return 0, io.EOF
	}
	rem := u.max - u.n
	if int64(len(p)) > rem {
		p = p[:rem]
	}
	n, err := u.r.Read(p)
	u.n += int64(n)
	return n, err
}

func authorizePortalChecklistItem(d *deal.Deal, accountID, email, itemID string) (*deal.ChecklistItem, error) {
	var item *deal.ChecklistItem
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			item = &d.Checklist[i]
			break
		}
	}
	if item == nil {
		return nil, errors.New("checklist item not found")
	}
	if item.PartyID == "" {
		// Deal-level checklist item without party restriction.
		return item, nil
	}

	d.EnsurePartiesFromLegacy()
	var myPartyID string
	if accountID != "" {
		for i := range d.Parties {
			if d.Parties[i].AccountID == accountID {
				myPartyID = d.Parties[i].ID
				break
			}
		}
	}
	if myPartyID == "" && email != "" {
		for i := range d.Parties {
			if strings.EqualFold(d.Parties[i].Email, email) {
				myPartyID = d.Parties[i].ID
				break
			}
		}
	}
	if myPartyID == "" && (accountID != "" || email != "") {
		for _, s := range d.Signers {
			if accountID != "" && s.AccountID == accountID {
				myPartyID = s.ID
				break
			}
			if email != "" && strings.EqualFold(s.Email, email) {
				myPartyID = s.ID
				break
			}
		}
	}
	if myPartyID == "" {
		return nil, ErrPortalAccessDenied
	}
	if item.PartyID == myPartyID {
		return item, nil
	}
	for i := range d.Parties {
		p := &d.Parties[i]
		if p.ID == item.PartyID && p.Representation != nil && p.Representation.RepresentativePartyID == myPartyID {
			return item, nil
		}
	}
	return nil, ErrPortalAccessDenied
}

// scanStoredUpload garante que o objeto enviado direto ao storage (fluxo
// presigned) passa pelo MESMO antivírus do upload server-side (P1-13). Objeto
// infectado ou acima do limite é removido do storage e a conclusão falha;
// scanner indisponível também recusa a conclusão (fail-closed), então o item
// nunca fica marcado como enviado sem verificação.
func (s *DealService) scanStoredUpload(ctx context.Context, bucket, storageKey string, size int64) error {
	if err := requireUploadSize(size); err != nil {
		return err
	}
	if s.virusScanner == nil {
		return fmt.Errorf("%w: virus scanner not configured for uploads", virusscan.ErrScannerUnavailable)
	}
	downloader, ok := s.storage.(storage.DownloadService)
	if !ok {
		return fmt.Errorf("%w: storage cannot read back presigned uploads", virusscan.ErrScannerUnavailable)
	}
	reader, _, _, err := downloader.Download(ctx, bucket, storageKey)
	if err != nil {
		return fmt.Errorf("failed to read presigned upload for scanning: %w", err)
	}
	defer reader.Close()

	head := make([]byte, 512)
	n, headErr := io.ReadFull(reader, head)
	if headErr != nil && !errors.Is(headErr, io.EOF) && !errors.Is(headErr, io.ErrUnexpectedEOF) {
		return fmt.Errorf("failed to read presigned upload header: %w", headErr)
	}
	if err := storage.RejectDangerousPayload(storageKey, head[:n]); err != nil {
		if deleteErr := s.storage.Delete(ctx, bucket, storageKey); deleteErr != nil {
			log.Printf("WARN: failed to delete unsafe presigned upload %s: %v", storageKey, deleteErr)
		}
		return fmt.Errorf("%w: %v", ErrInvalidUploadMetadata, err)
	}

	limited := &uploadSizeLimitReader{r: io.MultiReader(bytes.NewReader(head[:n]), reader), max: virusscan.MaxUploadBytes}
	_, scanErr := s.virusScanner.Scan(ctx, limited)
	if limited.exceeded || errors.Is(scanErr, virusscan.ErrFileTooLarge) {
		if deleteErr := s.storage.Delete(ctx, bucket, storageKey); deleteErr != nil {
			log.Printf("WARN: failed to delete oversized presigned upload %s: %v", storageKey, deleteErr)
		}
		if scanErr != nil && errors.Is(scanErr, virusscan.ErrFileTooLarge) {
			return scanErr
		}
		return fmt.Errorf("%w: object exceeds %d bytes", virusscan.ErrFileTooLarge, virusscan.MaxUploadBytes)
	}
	if scanErr != nil {
		if errors.Is(scanErr, virusscan.ErrVirusFound) {
			audit.Record(ctx, audit.Entry{
				Action:     "document.virus_rejected",
				EntityType: "deal",
				EntityID:   storageKey,
				Metadata:   map[string]any{"filename": storageKey, "error": scanErr.Error(), "origin": "presigned_upload"},
			})
			if deleteErr := s.storage.Delete(ctx, bucket, storageKey); deleteErr != nil {
				log.Printf("WARN: failed to delete infected presigned upload %s: %v", storageKey, deleteErr)
			}
		}
		return scanErr
	}
	return nil
}

func (s *DealService) CompleteMyChecklistItemUpload(ctx context.Context, accountID, email, name, dealID, itemID, storageKey, filename, contentType string, size int64) (*deal.Deal, error) {
	foundDeal, err := s.findMyDeal(ctx, accountID, email, dealID)
	if err != nil {
		return nil, err
	}

	d, err := s.portal().GetByID(ctx, foundDeal.TenantID, foundDeal.ID)
	if err != nil {
		return nil, err
	}
	expectedUpdatedAt := d.UpdatedAt

	if _, err := authorizePortalChecklistItem(d, accountID, email, itemID); err != nil {
		return nil, err
	}

	if !strings.HasPrefix(storageKey, checklistStoragePrefix(d.TenantID, d.ID)) {
		return nil, fmt.Errorf("%w: storage key does not belong to this deal", ErrPortalAccessDenied)
	}
	if err := validateChecklistUploadMetadata(filename, contentType, size); err != nil {
		return nil, err
	}
	if !strings.EqualFold(strings.TrimSpace(filepath.Ext(storageKey)), strings.TrimSpace(filepath.Ext(filename))) {
		return nil, fmt.Errorf("%w: storage key extension does not match file extension", ErrInvalidUploadMetadata)
	}
	if err := s.scanStoredUpload(ctx, "toca-documents", storageKey, size); err != nil {
		if errors.Is(err, ErrInvalidUploadMetadata) {
			return nil, err
		}
		return nil, fmt.Errorf("virus scan failed for %s: %w", filename, err)
	}

	uploadedBy := strings.TrimSpace(name)
	if uploadedBy == "" {
		uploadedBy = email
	}

	now := time.Now()
	found := false
	for i := range d.Checklist {
		if d.Checklist[i].ID == itemID {
			d.Checklist[i].Status = deal.ChecklistUploaded
			d.Checklist[i].RejectionReason = ""
			d.Checklist[i].UploadedAt = &now
			d.Checklist[i].StorageKey = storageKey
			d.Checklist[i].FileName = filename
			d.Checklist[i].ContentType = contentType
			d.Checklist[i].FileSize = size
			d.Checklist[i].UploadedBy = uploadedBy
			d.Checklist[i].FileURL = fmt.Sprintf("/api/v1/deals/%s/checklist/%s/download", d.ID, itemID)
			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("checklist item not found")
	}

	d.AddHistory(d.Status, accountID, "Documento enviado pelo portal do cliente (upload direto)")
	if err := s.portal().UpdateIfUnchanged(ctx, d, expectedUpdatedAt); err != nil {
		return nil, err
	}

	if item := d.ChecklistItemByID(itemID); item != nil {
		s.mirrorChecklistDocument(ctx, d, item, uploadedBy)
	}

	if s.eventBus != nil {
		evt := ClientDocumentUploadedEvent{
			DealID:            d.ID,
			ItemID:            itemID,
			FileName:          filename,
			TenantID:          d.TenantID,
			CustomerAccountID: accountID,
			Timestamp:         time.Now(),
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue client.document.uploaded event (presigned) for deal=%s item=%s: %v", d.ID, itemID, err)
		}
	}

	return d, nil
}
