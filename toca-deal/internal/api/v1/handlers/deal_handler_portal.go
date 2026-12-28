package handlers

import (
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// maskPortalEmail mantém o e-mail reconhecível no log sem expor o endereço
// inteiro (o portal é uma superfície de cliente final).
func maskPortalEmail(email string) string {
	at := strings.LastIndex(email, "@")
	if at <= 0 {
		return ""
	}
	local, domain := email[:at], email[at+1:]
	visible := local
	if len(visible) > 2 {
		visible = visible[:2]
	}
	return visible + "***@" + domain
}

// Authenticated client portal deal views, channels, favorites and signature
// projection live together with their PII-filtering helpers.

type ClientPortalDealDTO struct {
	*deal.Deal
	MyPartyID    string         `json:"my_party_id,omitempty"`
	MyRole       deal.PartyRole `json:"my_role,omitempty"`
	BrokerName   string         `json:"broker_name,omitempty"`
	BrokerAvatar string         `json:"broker_avatar,omitempty"`
}

func filterDealForPortalCaller(c *gin.Context, d *deal.Deal) *deal.Deal {
	if d == nil {
		return nil
	}
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	return dealForPortalCaller(d, findMyParty(d, accountID, email), accountID, email)
}

func findMyParty(d *deal.Deal, accountID, email string) *deal.Party {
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
			if strings.EqualFold(d.Parties[i].Email, email) {
				return &d.Parties[i]
			}
		}
	}

	if accountID != "" || email != "" {
		for _, s := range d.Signers {
			if accountID != "" && s.AccountID == accountID {
				for i := range d.Parties {
					if d.Parties[i].ID == s.ID {
						return &d.Parties[i]
					}
				}
			}
			if email != "" && strings.EqualFold(s.Email, email) {
				for i := range d.Parties {
					if d.Parties[i].ID == s.ID {
						return &d.Parties[i]
					}
				}
			}
		}
	}

	return nil
}

func accessiblePartyIDs(d *deal.Deal, my *deal.Party) map[string]bool {
	allowed := map[string]bool{}
	if d == nil || my == nil || my.ID == "" {
		return allowed
	}
	allowed[my.ID] = true
	for i := range d.Parties {
		p := &d.Parties[i]
		if p.ID != "" && p.Representation != nil && p.Representation.RepresentativePartyID == my.ID {
			allowed[p.ID] = true
		}
	}
	return allowed
}

func sanitizePortalDueDiligence(dd *deal.DueDiligence) *deal.DueDiligence {
	if dd == nil {
		return nil
	}
	return &deal.DueDiligence{
		Status:    dd.Status,
		UpdatedAt: dd.UpdatedAt,
	}
}

func maskPortalCounterparty(p deal.Party) deal.Party {
	var rep *deal.PartyRepresentation
	if p.Representation != nil {
		rep = &deal.PartyRepresentation{
			RepresentativePartyID:       p.Representation.RepresentativePartyID,
			AllowRepresentativeProposal: p.Representation.AllowRepresentativeProposal,
		}
	}
	return deal.Party{
		ID:                p.ID,
		Name:              p.Name,
		Kind:              p.Kind,
		Role:              p.Role,
		SpouseOfPartyID:   p.SpouseOfPartyID,
		NoSpouseDeclared:  p.NoSpouseDeclared,
		Representation:    rep,
		IsPrimary:         p.IsPrimary,
		SignatureRequired: p.SignatureRequired,
		SignStatus:        p.SignStatus,
		SignedAt:          p.SignedAt,
	}
}

func sanitizePortalOwnParty(p deal.Party) deal.Party {
	p.FieldProvenance = nil
	p.DueDiligence = sanitizePortalDueDiligence(p.DueDiligence)
	return p
}

func dealForPortal(d *deal.Deal, my *deal.Party) *deal.Deal {
	return dealForPortalCaller(d, my, "", "")
}

func dealForPortalCaller(d *deal.Deal, my *deal.Party, accountID, email string) *deal.Deal {
	if d == nil {
		return nil
	}
	copyDeal := *d

	// Strip internal economics, agency artifacts and sensitive overrides.
	copyDeal.Commission = 0
	copyDeal.BrokerParticipations = nil
	copyDeal.AnalysisOverrides = nil
	copyDeal.Documents = nil
	copyDeal.IdempotencyKey = ""
	copyDeal.OwnerID = ""
	copyDeal.CustomerID = ""
	copyDeal.LeadID = ""
	copyDeal.DueDiligence = sanitizePortalDueDiligence(d.DueDiligence)

	if my == nil {
		copyDeal.Parties = nil
		copyDeal.Checklist = nil
		copyDeal.Favorites = nil
		copyDeal.Proposals = nil
		copyDeal.History = nil
		copyDeal.Signers = nil
		copyDeal.DueDiligence = nil
		return &copyDeal
	}

	if my.LeadID != "" {
		copyDeal.LeadID = my.LeadID
	}

	allowed := accessiblePartyIDs(d, my)

	// History: keep stage transition timestamps only (no internal user IDs or notes).
	if len(d.History) > 0 {
		history := make([]deal.History, 0, len(d.History))
		for _, h := range d.History {
			history = append(history, deal.History{
				ID:        h.ID,
				DealID:    h.DealID,
				Status:    h.Status,
				Timestamp: h.Timestamp,
			})
		}
		copyDeal.History = history
	}

	// Proposals: omit DRAFT and internal actor/follow-up metadata.
	if len(d.Proposals) > 0 {
		proposals := make([]deal.Proposal, 0, len(d.Proposals))
		for _, p := range d.Proposals {
			if p.Status == deal.ProposalStatusDraft {
				continue
			}
			sanitized := deal.Proposal{
				ID:            p.ID,
				Value:         p.Value,
				CounterValue:  p.CounterValue,
				PaymentMethod: p.PaymentMethod,
				Installments:  p.Installments,
				DownPayment:   p.DownPayment,
				Status:        p.Status,
				CreatedAt:     p.CreatedAt,
				Notes:         p.Notes,
			}
			if len(p.AcceptedBy) > 0 {
				sanitized.AcceptedBy = make([]deal.ProposalAcceptance, 0, len(p.AcceptedBy))
				for _, acc := range p.AcceptedBy {
					sanitized.AcceptedBy = append(sanitized.AcceptedBy, deal.ProposalAcceptance{
						PartyID:    acc.PartyID,
						Role:       acc.Role,
						AcceptedAt: acc.AcceptedAt,
					})
				}
			}
			proposals = append(proposals, sanitized)
		}
		copyDeal.Proposals = proposals
	}

	// Parties: full own/represented party (minus internal due-diligence/provenance);
	// counterparties masked strictly to identity label + role + signing state.
	parties := make([]deal.Party, 0, 3)
	parties = append(parties, sanitizePortalOwnParty(*my))

	customerRole := deal.PartyRoleTenant
	if copyDeal.Type == deal.TypeSale {
		customerRole = deal.PartyRoleBuyer
	}

	addIfNotExists := func(p *deal.Party) {
		if p == nil {
			return
		}
		for i := range parties {
			if parties[i].ID == p.ID {
				return
			}
		}
		if allowed[p.ID] {
			parties = append(parties, sanitizePortalOwnParty(*p))
			return
		}
		parties = append(parties, maskPortalCounterparty(*p))
	}

	switch my.Role {
	case deal.PartyRoleOwner:
		cust := d.PrimaryByRole(customerRole)
		addIfNotExists(cust)
		if cust != nil && cust.Representation != nil && cust.Representation.RepresentativePartyID != "" {
			for i := range d.Parties {
				if d.Parties[i].ID == cust.Representation.RepresentativePartyID {
					addIfNotExists(&d.Parties[i])
					break
				}
			}
		}
	case deal.PartyRoleTenant, deal.PartyRoleBuyer:
		own := d.PrimaryByRole(deal.PartyRoleOwner)
		addIfNotExists(own)
		if own != nil && own.Representation != nil && own.Representation.RepresentativePartyID != "" {
			for i := range d.Parties {
				if d.Parties[i].ID == own.Representation.RepresentativePartyID {
					addIfNotExists(&d.Parties[i])
					break
				}
			}
		}
	default:
		addIfNotExists(d.PrimaryByRole(customerRole))
		addIfNotExists(d.PrimaryByRole(deal.PartyRoleOwner))
	}

	for i := range d.Parties {
		if d.Parties[i].Representation != nil && d.Parties[i].Representation.RepresentativePartyID == my.ID {
			addIfNotExists(&d.Parties[i])
		}
	}
	copyDeal.Parties = parties

	// Signers: drop forensic evidence and other signers' emails/account IDs/URLs.
	if len(d.Signers) > 0 {
		signers := make([]deal.Signer, 0, len(d.Signers))
		for _, s := range d.Signers {
			isMine := (accountID != "" && s.AccountID == accountID) ||
				(email != "" && strings.EqualFold(s.Email, email)) ||
				(my.ID != "" && s.ID == my.ID)
			sanitized := deal.Signer{
				ID:         s.ID,
				Name:       s.Name,
				Role:       s.Role,
				Status:     s.Status,
				SignedAt:   s.SignedAt,
				IsRequired: s.IsRequired,
			}
			if isMine {
				sanitized.Email = s.Email
				sanitized.SignatureURL = s.SignatureURL
			}
			signers = append(signers, sanitized)
		}
		copyDeal.Signers = signers
	}

	// Checklist: only unassigned or caller/represented party items; never leak storage_key.
	if len(d.Checklist) > 0 {
		checklist := make([]deal.ChecklistItem, 0, len(d.Checklist))
		for _, item := range d.Checklist {
			if item.PartyID != "" && !allowed[item.PartyID] {
				continue
			}
			item.StorageKey = ""
			checklist = append(checklist, item)
		}
		copyDeal.Checklist = checklist
	} else {
		copyDeal.Checklist = nil
	}

	// Favorites: caller's own favorites only.
	if len(d.Favorites) > 0 && accountID != "" {
		favs := make([]deal.Favorite, 0, len(d.Favorites))
		for _, f := range d.Favorites {
			if f.AccountID == accountID {
				favs = append(favs, f)
			}
		}
		copyDeal.Favorites = favs
	} else {
		copyDeal.Favorites = nil
	}

	return &copyDeal
}

// ── Client Portal Handlers ──

// GetMyLeads godoc
// @Summary      Get client's leads
// @Description  Get all leads/interests where the user is the client
// @Tags         client-portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/leads [get]
func (h *DealHandler) GetMyLeads(c *gin.Context) {
	accountID, err := context.GetAccountID(c.Request.Context())
	if err != nil || accountID == "" {
		response.Forbidden(c, "user context required")
		return
	}

	leads, err := h.service.GetMyLeads(c.Request.Context(), accountID)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Client leads retrieved successfully", leads)
}

// GetMyDeals godoc
// @Summary      Get my deals
// @Description  List deals where the current user is a signer
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=[]deal.Deal}
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals [get]
func (h *DealHandler) GetMyDeals(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	type brokerDisplay struct {
		name   string
		avatar string
	}
	brokerCache := make(map[string]brokerDisplay)
	out := make([]ClientPortalDealDTO, 0, len(deals))
	for _, d := range deals {
		my := findMyParty(d, accountID, email)
		myID := ""
		myRole := deal.PartyRole("")
		if my != nil {
			myID = my.ID
			myRole = my.Role
		}
		var bInfo brokerDisplay
		if d.BrokerID != "" && d.TenantID != "" {
			key := d.TenantID + ":" + d.BrokerID
			cached, ok := brokerCache[key]
			if !ok {
				name, avatar := h.service.LookupBrokerForPortal(c.Request.Context(), d.TenantID, d.BrokerID)
				cached = brokerDisplay{name: name, avatar: avatar}
				brokerCache[key] = cached
			}
			bInfo = cached
		}
		out = append(out, ClientPortalDealDTO{
			Deal:         dealForPortalCaller(d, my, accountID, email),
			MyPartyID:    myID,
			MyRole:       myRole,
			BrokerName:   bInfo.name,
			BrokerAvatar: bInfo.avatar,
		})
	}

	if len(out) == 0 {
		// Sintoma de suporte: lista vazia significa que nenhum negócio casou a
		// identidade do token (account_id/e-mail do JWT × metadata->'signers').
		// Registrar a identidade USADA evita repetir a caçada (RLS × roteamento
		// × cadastro) a cada relato de "não aparece no portal".
		logger.Warn("client portal deals resolved empty",
			"account_id", accountID,
			"email", maskPortalEmail(email),
			"has_account", accountID != "",
			"has_email", email != "",
			"service_tx", database.ServiceTxFromCtx(c.Request.Context()))
	}

	response.Success(c, "Deals retrieved successfully", out)
}

func (h *DealHandler) ListMyChannels(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())

	if accountID == "" {
		response.Unauthorized(c, "account authentication required")
		return
	}

	channels, err := h.service.ListMyChannels(c.Request.Context(), accountID)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Channels retrieved successfully", channels)
}

func (h *DealHandler) GetMyDealChannel(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	dealID := c.Param("id")

	if accountID == "" && email == "" {
		response.Unauthorized(c, "authentication required")
		return
	}

	channel, err := h.service.GetMyDealChannel(c.Request.Context(), accountID, email, dealID)
	if err != nil {
		respondPortalError(c, err)
		return
	}

	response.Success(c, "Channel retrieved successfully", channel)
}

func (h *DealHandler) OpenMyDealBrokerChannel(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	dealID := c.Param("id")

	if accountID == "" && email == "" {
		response.Unauthorized(c, "authentication required")
		return
	}

	channel, err := h.service.OpenMyDealBrokerChannel(c.Request.Context(), accountID, email, dealID)
	if err != nil {
		if err.Error() == "deal has no assigned broker" || err.Error() == "deal has no client account" {
			response.ValidationError(c, err.Error())
			return
		}
		respondPortalError(c, err)
		return
	}

	response.Success(c, "Broker direct channel opened", gin.H{
		"channel_id": channel.ID,
		"id":         channel.ID,
	})
}

// GetMyDeal godoc
// @Summary      Get my deal
// @Description  Get a deal by ID where the current user is a signer
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id} [get]
func (h *DealHandler) GetMyDeal(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	var foundDeal *deal.Deal
	for _, d := range deals {
		if d.ID == id {
			foundDeal = d
			break
		}
	}

	if foundDeal == nil {
		response.Forbidden(c, "deal not found or access denied")
		return
	}

	my := findMyParty(foundDeal, accountID, email)
	myID := ""
	myRole := deal.PartyRole("")
	if my != nil {
		myID = my.ID
		myRole = my.Role
	}

	brokerName, brokerAvatar := h.service.LookupBrokerForPortal(c.Request.Context(), foundDeal.TenantID, foundDeal.BrokerID)
	response.Success(c, "Deal retrieved successfully", ClientPortalDealDTO{
		Deal:         dealForPortalCaller(foundDeal, my, accountID, email),
		MyPartyID:    myID,
		MyRole:       myRole,
		BrokerName:   brokerName,
		BrokerAvatar: brokerAvatar,
	})
}

type AddFavoriteRequest struct {
	PropertyID string `json:"property_id" binding:"required"`
}

func (h *DealHandler) GetMyDealFavorites(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	ids, err := h.service.ListMyDealFavorites(c.Request.Context(), accountID, email, id)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Favorites retrieved successfully", ids)
}

func (h *DealHandler) AddMyDealFavorite(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req AddFavoriteRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	d, err := h.service.AddMyDealFavorite(c.Request.Context(), accountID, email, id, req.PropertyID)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "property_id is required" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Favorite added successfully", filterDealForPortalCaller(c, d))
}

func (h *DealHandler) RemoveMyDealFavorite(c *gin.Context) {
	id := c.Param("id")
	propertyID := c.Param("propertyId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.RemoveMyDealFavorite(c.Request.Context(), accountID, email, id, propertyID)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "property_id is required" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Favorite removed successfully", filterDealForPortalCaller(c, d))
}

func (h *DealHandler) GetMyDealProperty(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	p, err := h.service.GetMyDealProperty(c.Request.Context(), accountID, email, id)
	if err != nil {
		respondPortalError(c, err)
		return
	}
	response.Success(c, "Property retrieved successfully", p)
}

// ClientPortalSignatureDTO is the per-deal view of the signature pipeline
// shown to the portal client. Other signers are PII-filtered (name + role
// + status only) — email/phone/document never leak through this endpoint.
type ClientPortalSignerDTO struct {
	SignerID string `json:"signer_id"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Status   string `json:"status"`
	SignedAt string `json:"signed_at,omitempty"`
	// RequestSignatureKey is the per-signer Clicksign widget token. Only
	// populated for the calling user's record (MySigner) — never leaks
	// for OtherSigners.
	RequestSignatureKey string `json:"request_signature_key,omitempty"`
	// SigningURL é a URL de assinatura do provider ativo. Apenas MySigner.
	// Documenso: https://<base>/sign/<token>. Clicksign: vazio (usa widget embed).
	SigningURL string `json:"signing_url,omitempty"`
}

type ClientPortalSignatureDTO struct {
	HasEnvelope    bool                    `json:"has_envelope"`
	ContractID     string                  `json:"contract_id,omitempty"`
	IsAmendment    bool                    `json:"is_amendment,omitempty"`
	EnvelopeID     string                  `json:"envelope_id,omitempty"`
	EnvelopeStatus string                  `json:"envelope_status,omitempty"`
	Environment    string                  `json:"environment,omitempty"`
	Deadline       string                  `json:"deadline,omitempty"`
	SignedDocURL   string                  `json:"signed_document_url,omitempty"`
	MySigner       *ClientPortalSignerDTO  `json:"my_signer,omitempty"`
	OtherSigners   []ClientPortalSignerDTO `json:"other_signers"`
	SignedCount    int                     `json:"signed_count"`
	TotalCount     int                     `json:"total_count"`
	// Provider indica qual backend: "clicksign" | "documenso".
	Provider string `json:"provider,omitempty"`
}

// GetMyDealSignature godoc
// @Summary      Signature status for the calling portal user
// @Description  Returns envelope status + the user's own signer record + a
// @Description  PII-filtered list of the other signers (name, role, status).
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=ClientPortalSignatureDTO}
// @Router       /client-portal/deals/{id}/signature [get]
func (h *DealHandler) GetMyDealSignature(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	if h.contractService == nil {
		response.InternalServerError(c, "signature view not wired")
		return
	}

	// Access check piggybacks on the existing portal pattern: the caller
	// must appear as a signer on the deal. ListBySignerIdentity already
	// filters by accountID/email.
	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalError(c, err)
		return
	}
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == id {
			found = d
			break
		}
	}
	if found == nil {
		response.Forbidden(c, "deal not found or access denied")
		return
	}

	sigEmail := email
	if my := findMyParty(found, accountID, email); my != nil && strings.TrimSpace(my.Email) != "" {
		sigEmail = my.Email
	} else if accountID != "" {
		for _, s := range found.Signers {
			if s.AccountID == accountID && strings.TrimSpace(s.Email) != "" {
				sigEmail = s.Email
				break
			}
		}
	}
	view, err := h.contractService.GetPortalSignatureView(c.Request.Context(), found.TenantID, id, sigEmail)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	dto := ClientPortalSignatureDTO{
		HasEnvelope:    view.HasEnvelope,
		ContractID:     view.ContractID,
		IsAmendment:    view.IsAmendment,
		EnvelopeID:     view.EnvelopeID,
		EnvelopeStatus: view.EnvelopeStatus,
		Environment:    view.Environment,
		Deadline:       view.Deadline,
		SignedDocURL:   view.SignedDocURL,
		SignedCount:    view.SignedCount,
		TotalCount:     view.TotalCount,
		OtherSigners:   make([]ClientPortalSignerDTO, 0, len(view.OtherSigners)),
	}
	dto.Provider = view.Provider
	if view.MySigner != nil {
		dto.MySigner = &ClientPortalSignerDTO{
			SignerID:            view.MySigner.SignerID,
			Name:                view.MySigner.Name,
			Role:                view.MySigner.Role,
			Status:              view.MySigner.Status,
			SignedAt:            view.MySigner.SignedAt,
			RequestSignatureKey: view.MySigner.RequestSignatureKey,
			SigningURL:          view.MySigner.SigningURL,
		}
	}
	for _, s := range view.OtherSigners {
		dto.OtherSigners = append(dto.OtherSigners, ClientPortalSignerDTO{
			SignerID: s.SignerID,
			Name:     s.Name,
			Role:     s.Role,
			Status:   s.Status,
			SignedAt: s.SignedAt,
		})
	}
	response.Success(c, "Signature view retrieved successfully", dto)
}

func (h *DealHandler) GetMyDealRecommendations(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	props, err := h.service.GetMyDealRecommendations(c.Request.Context(), accountID, email, id, 10)
	if err != nil {
		respondPortalError(c, err)
		return
	}
	response.Success(c, "Recommendations retrieved successfully", props)
}
