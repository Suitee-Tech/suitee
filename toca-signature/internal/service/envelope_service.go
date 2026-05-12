package service

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	pkgvalidation "github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/pdf"
)

// Sentinel errors so handlers can map domain failures to specific HTTP codes
// (404 vs 409 vs 400) via errors.Is.
var (
	ErrEnvelopeNotFound = errors.New("envelope not found")
	ErrSignerNotFound   = errors.New("signer not found")
)

// PDFFetcher is kept as a tiny alias around pdf.Renderer so the rest of the
// service package (and tests) don't need to import the pdf package. New
// code should target pdf.Renderer directly.
type PDFFetcher = pdf.Renderer

// DealLookup is the slice of clients.DealClient EnvelopeService actually uses.
// Defining the interface in this package keeps the service independently
// testable without faking the entire pkg/clients surface.
type DealLookup interface {
	GetContract(ctx context.Context, tenantID, contractID string) (*clients.ContractDTO, error)
}

// EnvelopeService is the orchestrator: it pulls a contract from toca-deal,
// renders the document, and walks the Clicksign create-envelope pipeline,
// persisting the local SignatureEnvelope along the way.
type EnvelopeService struct {
	repo       envelope.Repository
	clicksign  clicksign.API
	credsProv  credential.CredentialProvider
	dealClient DealLookup
	renderer   PDFFetcher
	eventBus   events.EventBus
	now        func() time.Time
}

func NewEnvelopeService(
	repo envelope.Repository,
	cs clicksign.API,
	cp credential.CredentialProvider,
	dl DealLookup,
	renderer PDFFetcher,
	bus events.EventBus,
) *EnvelopeService {
	if renderer == nil {
		renderer = pdf.NewDefaultRenderer(nil)
	}
	return &EnvelopeService{
		repo:       repo,
		clicksign:  cs,
		credsProv:  cp,
		dealClient: dl,
		renderer:   renderer,
		eventBus:   bus,
		now:        time.Now,
	}
}

// CreateOptions controls per-signer auth methods and envelope-wide settings.
// SignerAuth maps the *internal* SignerID (from Contract.Signatory.ID) to
// the list of auth methods to enforce.
type CreateOptions struct {
	SignerAuth map[string][]envelope.AuthMethod
	Locale     string
	Deadline   *time.Time
}

// CreateForContract is the entrypoint called from the SignatureRequestedEvent
// subscriber and from POST /signature/envelopes/:id/resend.
//
// Idempotency: if there is already an active envelope for the contract, return
// it untouched. An "active" envelope is one whose status is NOT in
// {CANCELED, EXPIRED, REFUSED, ERROR}. The unique partial index in Postgres
// enforces this at the DB level.
//
// Error handling: any failure after step 4 (CreateEnvelope on Clicksign side
// succeeded but a subsequent step failed) is persisted with status=ERROR and
// last_error populated. The operator can then resend or cancel via the UI.
func (s *EnvelopeService) CreateForContract(ctx context.Context, tenantID, contractID string, opts CreateOptions) (*envelope.SignatureEnvelope, error) {
	// 1. Idempotency check.
	if existing, err := s.repo.GetByContractID(ctx, tenantID, contractID); err != nil {
		return nil, fmt.Errorf("check existing envelope: %w", err)
	} else if existing != nil && isActive(existing.Status) {
		return existing, nil
	}

	// 2. Fetch contract details from toca-deal.
	contract, err := s.dealClient.GetContract(ctx, tenantID, contractID)
	if err != nil {
		return nil, fmt.Errorf("fetch contract: %w", err)
	}
	if contract == nil {
		return nil, errors.New("contract not found")
	}
	if len(contract.Signatories) == 0 {
		return nil, errors.New("contract has no signatories")
	}

	// 3. Resolve credentials so we know which environment (sandbox vs prod)
	// to record on the envelope. Failures here surface before we touch
	// Clicksign so we can fail fast with a clear message.
	creds, err := s.credsProv.Get(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("load clicksign credentials: %w", err)
	}

	// 4. Build the local envelope shell so we can persist it as soon as we
	// have a Clicksign envelope id.
	signers := signersFromContract(contract.Signatories, opts.SignerAuth)
	env, err := envelope.New(tenantID, contractID, contract.DealID, creds.Environment, signers)
	if err != nil {
		return nil, err
	}

	// 5. Render PDF before any network call to Clicksign — if rendering
	// fails we'd rather fail before creating an empty envelope on their
	// side (which would then need cleanup).
	pdfBytes, err := s.renderer.Render(ctx, contract.ID, contract.Content)
	if err != nil {
		env.MarkError(fmt.Sprintf("pdf fetch: %v", err))
		_ = s.repo.Create(ctx, env)
		return env, err
	}

	log := logger.With(
		"component", "envelope_service",
		"envelope_id", env.ID,
		"contract_id", contractID,
		"tenant_id", tenantID,
	)
	log.Info("clicksign pipeline starting",
		"signers", len(env.Signers),
		"environment", creds.Environment,
	)

	// 6. Create envelope on Clicksign. On success persist the local row
	// before any subsequent step so a webhook arriving mid-pipeline can
	// still find us via external_envelope_id.
	envName := envelopeName(contract)
	csEnv, err := s.clicksign.CreateEnvelope(ctx, tenantID, envName)
	if err != nil {
		log.Error("create envelope failed", "error", err)
		env.MarkError(fmt.Sprintf("create envelope: %v", err))
		_ = s.repo.Create(ctx, env)
		return env, err
	}
	env.ExternalEnvelopeID = csEnv.ID
	env.Status = envelope.StatusDraft
	log.Info("create envelope ok", "external_id", csEnv.ID)
	if err := s.repo.Create(ctx, env); err != nil {
		// We have a leaked envelope on Clicksign, but no local row to
		// retry from. Best we can do is propagate the error; an operator
		// will see the leak through the Clicksign dashboard.
		log.Error("persist envelope failed (clicksign envelope leaked)",
			"external_id", csEnv.ID, "error", err)
		return nil, fmt.Errorf("persist envelope: %w", err)
	}

	// 7. Upload document.
	docReq := DocumentRequest(contract.ID, pdfBytes)
	doc, err := s.clicksign.UploadDocument(ctx, tenantID, csEnv.ID, docReq)
	if err != nil {
		log.Error("upload document failed", "error", err)
		env.MarkError(fmt.Sprintf("upload document: %v", err))
		_ = s.repo.Update(ctx, env)
		return env, err
	}
	log.Info("upload document ok", "document_key", doc.ID, "size_bytes", len(pdfBytes))
	env.Document = &envelope.Document{
		ClicksignDocumentKey: doc.ID,
		SHA256:               sha256Hex(pdfBytes),
		SizeBytes:            int64(len(pdfBytes)),
		Filename:             docReq.Filename,
	}

	// 8. Add signers + qualification + authentication requirements.
	for i := range env.Signers {
		signerReq := signerRequest(env.Signers[i])
		signerID := env.Signers[i].SignerID
		if err := validateSignerForClicksign(signerReq); err != nil {
			log.Error("invalid signer payload — won't reach Clicksign",
				"signer_id", signerID, "name", signerReq.Name, "email", signerReq.Email, "error", err)
			env.MarkError(fmt.Sprintf("signer %s invalid: %v", signerID, err))
			_ = s.repo.Update(ctx, env)
			return env, fmt.Errorf("signer %s: %w", signerID, err)
		}
		csSigner, err := s.clicksign.AddSigner(ctx, tenantID, csEnv.ID, signerReq)
		if err != nil {
			// Include the actual name/email sent so the operator can spot
			// formatting issues (the Clicksign 400 "name não está em um
			// formato válido" message doesn't echo back the offending value).
			log.Error("add signer failed",
				"signer_id", signerID,
				"name", signerReq.Name,
				"email", signerReq.Email,
				"error", err)
			env.MarkError(fmt.Sprintf("add signer %s: %v", signerID, err))
			_ = s.repo.Update(ctx, env)
			return env, err
		}
		env.Signers[i].ClicksignSignerKey = csSigner.ID
		env.Signers[i].RequestSignatureKey = csSigner.Attributes.RequestSignatureKey
		log.Info("add signer ok",
			"signer_id", signerID,
			"signer_key", csSigner.ID,
			"has_request_key", csSigner.Attributes.RequestSignatureKey != "",
		)

		// Qualification (role).
		if _, err := s.clicksign.AddRequirement(ctx, tenantID, csEnv.ID,
			clicksign.RequirementRequest{
				Action: clicksign.RequirementActionAgree,
				Role:   string(env.Signers[i].Role),
			},
			clicksign.RequirementRelationships{
				Document: docRel(doc.ID),
				Signer:   signerRel(csSigner.ID),
			},
		); err != nil {
			log.Error("add qualification requirement failed",
				"signer_id", signerID, "role", env.Signers[i].Role, "error", err)
			env.MarkError(fmt.Sprintf("add qualification req for %s: %v", signerID, err))
			_ = s.repo.Update(ctx, env)
			return env, err
		}

		// Authentication: emit one Clicksign requirement per atom. Most
		// AuthMethods map 1:1, but composites like "selfie+document" expand
		// into two requirements (`selfie` + `official_document`).
		authAtoms := expandAuthMethods(env.Signers[i].Auth)
		if len(authAtoms) == 0 {
			// Fail loud — a signer without any auth requirement won't get
			// notified by Clicksign at all (this is the "documento não
			// chega" failure mode).
			log.Warn("signer has no auth methods (clicksign will not notify)", "signer_id", signerID)
		}
		for _, authVal := range authAtoms {
			if _, err := s.clicksign.AddRequirement(ctx, tenantID, csEnv.ID,
				clicksign.RequirementRequest{
					Action: clicksign.RequirementActionProvideEvidence,
					Auth:   authVal,
				},
				clicksign.RequirementRelationships{
					Document: docRel(doc.ID),
					Signer:   signerRel(csSigner.ID),
				},
			); err != nil {
				log.Error("add auth requirement failed",
					"signer_id", signerID, "auth", authVal, "error", err)
				env.MarkError(fmt.Sprintf("add %s auth req for %s: %v", authVal, signerID, err))
				_ = s.repo.Update(ctx, env)
				return env, err
			}
			log.Info("add auth requirement ok", "signer_id", signerID, "auth", authVal)
		}
	}

	// 9. Activate envelope, then explicitly trigger notifications. In
	// Clicksign v3, `status=running` makes the envelope actionable, but the
	// signing invitations are sent by POST /notifications.
	log.Info("activating envelope")
	if _, err := s.clicksign.ActivateEnvelope(ctx, tenantID, csEnv.ID); err != nil {
		log.Error("activate envelope failed", "error", err)
		env.MarkError(fmt.Sprintf("activate envelope: %v", err))
		_ = s.repo.Update(ctx, env)
		return env, err
	}
	log.Info("sending clicksign notifications")
	if err := s.clicksign.ResendNotification(ctx, tenantID, csEnv.ID, ""); err != nil {
		log.Error("send notifications failed", "error", err)
		env.MarkError(fmt.Sprintf("send notifications: %v", err))
		_ = s.repo.Update(ctx, env)
		return env, err
	}
	env.Status = envelope.StatusRunning
	env.UpdatedAt = s.now()
	if err := s.repo.Update(ctx, env); err != nil {
		return env, fmt.Errorf("persist running envelope: %w", err)
	}
	log.Info("envelope running — pipeline complete", "signers_notified", len(env.Signers))

	return env, nil
}

// ResendNotification asks Clicksign to re-send the signing notification for
// either a specific signer (signerID != "") or every pending signer in the
// envelope. Only valid for active envelopes — finished/canceled/refused/
// expired envelopes are rejected before any network call.
func (s *EnvelopeService) ResendNotification(ctx context.Context, tenantID, envelopeID, signerID string) (*envelope.SignatureEnvelope, error) {
	env, err := s.repo.GetByID(ctx, tenantID, envelopeID)
	if err != nil {
		return nil, err
	}
	if env == nil {
		return nil, ErrEnvelopeNotFound
	}
	if env.ExternalEnvelopeID == "" {
		return nil, fmt.Errorf("envelope has not been created on clicksign yet")
	}
	// Resend only makes sense while signers can still act — that is, after
	// activation (RUNNING/PARTIALLY_SIGNED). DRAFT/PENDING means the pipeline
	// hasn't activated yet; FINISHED/CANCELED/REFUSED/EXPIRED/ERROR are
	// terminal.
	if env.Status != envelope.StatusRunning && env.Status != envelope.StatusPartiallySigned {
		return nil, fmt.Errorf("envelope status %s does not allow resend", env.Status)
	}

	signerKey := ""
	if signerID != "" {
		s := env.SignerByID(signerID)
		if s == nil {
			return nil, ErrSignerNotFound
		}
		if s.Status == envelope.SignerStatusSigned {
			return env, fmt.Errorf("signer %s has already signed", signerID)
		}
		signerKey = s.ClicksignSignerKey
		if signerKey == "" {
			return env, fmt.Errorf("signer %s has no clicksign key (not yet added)", signerID)
		}
	}

	if err := s.clicksign.ResendNotification(ctx, tenantID, env.ExternalEnvelopeID, signerKey); err != nil {
		return env, fmt.Errorf("resend notification: %w", err)
	}
	return env, nil
}

// Reconcile pulls the current envelope state from Clicksign and applies any
// status drift to the local copy + republishes the matching domain events.
// Built as the manual fallback for envelopes that didn't get webhook updates
// applied locally (e.g. payload shape regressions, RabbitMQ outages, or
// envelopes that ack'd 200 with "envelope not found locally" before the
// document.key fallback shipped).
//
// Idempotent: republished events carry deterministic EventIDs derived from
// the envelope external id so consumers (toca-deal) dedup via processed_events.
func (s *EnvelopeService) Reconcile(ctx context.Context, tenantID, envelopeID string) (*envelope.SignatureEnvelope, error) {
	env, err := s.repo.GetByID(ctx, tenantID, envelopeID)
	if err != nil {
		return nil, err
	}
	if env == nil {
		return nil, ErrEnvelopeNotFound
	}
	if env.ExternalEnvelopeID == "" {
		return nil, fmt.Errorf("envelope has not been created on clicksign yet")
	}

	remote, err := s.clicksign.GetEnvelope(ctx, tenantID, env.ExternalEnvelopeID)
	if err != nil {
		return env, fmt.Errorf("fetch envelope from clicksign: %w", err)
	}
	if remote == nil {
		return env, fmt.Errorf("clicksign returned empty envelope")
	}

	now := s.now()
	deliveryID := "reconcile:" + env.ExternalEnvelopeID + ":" + now.UTC().Format(time.RFC3339)

	// Clicksign envelope statuses we care about: "running", "closed",
	// "canceled". The exact strings depend on the API version — match
	// defensively.
	remoteStatus := strings.ToLower(strings.TrimSpace(remote.Attributes.Status))
	switch remoteStatus {
	case "closed", "finished":
		if env.Status == envelope.StatusFinished {
			return env, nil // already aligned
		}
		// Mark every still-pending signer as signed (we don't have per-signer
		// timestamps from GetEnvelope, so we use `now` as the best estimate
		// and publish signer_signed for each so toca-deal can reflect them).
		for i := range env.Signers {
			if env.Signers[i].Status != envelope.SignerStatusSigned {
				signed := now
				env.Signers[i].Status = envelope.SignerStatusSigned
				env.Signers[i].SignedAt = &signed
				if err := s.publishSignerSignedFromReconcile(ctx, env, &env.Signers[i], now, deliveryID); err != nil {
					return env, err
				}
			}
		}
		env.Status = envelope.StatusFinished
		env.FinishedAt = &now
		env.UpdatedAt = now
		if err := s.repo.Update(ctx, env); err != nil {
			return env, err
		}
		if err := s.publishEnvelopeFinishedFromReconcile(ctx, env, now, deliveryID); err != nil {
			return env, err
		}
	case "canceled":
		if env.Status == envelope.StatusCanceled {
			return env, nil
		}
		env.MarkCanceled()
		if err := s.repo.Update(ctx, env); err != nil {
			return env, err
		}
		if err := s.publishRefusedFromReconcile(ctx, env, "envelope canceled (reconciled)", now, deliveryID); err != nil {
			return env, err
		}
	case "running":
		// Remote says running and local says something else — promote local
		// to RUNNING + emit envelope_started so toca-deal can move the
		// contract out of DRAFT.
		if env.Status == envelope.StatusDraft || env.Status == envelope.StatusPending {
			env.Status = envelope.StatusRunning
			env.UpdatedAt = now
			if err := s.repo.Update(ctx, env); err != nil {
				return env, err
			}
			if err := s.publishEnvelopeStartedFromReconcile(ctx, env, now, deliveryID); err != nil {
				return env, err
			}
		}
	default:
		// Unknown / nothing to reconcile — return as-is. Could be "draft"
		// (operator created on Clicksign side and we haven't picked it up).
	}
	return env, nil
}

// publish*FromReconcile delegate to the regular webhook publishers via the
// WebhookService. Kept private here so the envelope service stays the only
// caller side of the bus during reconciliation.
func (s *EnvelopeService) publishSignerSignedFromReconcile(ctx context.Context, env *envelope.SignatureEnvelope, signer *envelope.Signer, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.Publish(ctx, pkgevents.SignatureSignerSignedEvent{
		EventIDVal: deliveryID + ":signer:" + signer.SignerID,
		Data: pkgevents.SignatureSignerSignedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			SignerID:           signer.SignerID,
			SignerEmail:        signer.Email,
			SignedAt:           at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *EnvelopeService) publishEnvelopeFinishedFromReconcile(ctx context.Context, env *envelope.SignatureEnvelope, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.Publish(ctx, pkgevents.SignatureEnvelopeFinishedEvent{
		EventIDVal: deliveryID + ":finished",
		Data: pkgevents.SignatureEnvelopeFinishedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			FinishedAt:         at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *EnvelopeService) publishRefusedFromReconcile(ctx context.Context, env *envelope.SignatureEnvelope, reason string, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.Publish(ctx, pkgevents.SignatureRefusedEvent{
		EventIDVal: deliveryID + ":refused",
		Data: pkgevents.SignatureRefusedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			Reason:             reason,
			RefusedAt:          at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *EnvelopeService) publishEnvelopeStartedFromReconcile(ctx context.Context, env *envelope.SignatureEnvelope, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.Publish(ctx, pkgevents.SignatureEnvelopeStartedEvent{
		EventIDVal: deliveryID + ":started",
		Data: pkgevents.SignatureEnvelopeStartedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			StartedAt:          at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

// Cancel terminates an envelope on Clicksign and locally.
func (s *EnvelopeService) Cancel(ctx context.Context, tenantID, envelopeID string) (*envelope.SignatureEnvelope, error) {
	env, err := s.repo.GetByID(ctx, tenantID, envelopeID)
	if err != nil {
		return nil, err
	}
	if env == nil {
		return nil, errors.New("envelope not found")
	}
	if env.ExternalEnvelopeID != "" {
		if err := s.clicksign.CancelEnvelope(ctx, tenantID, env.ExternalEnvelopeID); err != nil {
			// Local-only cancel still has value (operator wants to retry);
			// log via last_error and continue.
			env.LastError = fmt.Sprintf("cancel on clicksign failed: %v", err)
		}
	}
	env.MarkCanceled()
	if err := s.repo.Update(ctx, env); err != nil {
		return nil, err
	}
	return env, nil
}

// helpers -------------------------------------------------------------------

func isActive(s envelope.Status) bool {
	switch s {
	case envelope.StatusCanceled, envelope.StatusExpired, envelope.StatusRefused, envelope.StatusError:
		return false
	}
	return true
}

func signersFromContract(sigs []clients.ContractSignatoryDTO, authByID map[string][]envelope.AuthMethod) []envelope.Signer {
	out := make([]envelope.Signer, 0, len(sigs))
	for _, s := range sigs {
		auth := authByID[s.ID]
		if len(auth) == 0 {
			// fall back to whatever the contract carries; default to email.
			for _, a := range s.AuthMethods {
				auth = append(auth, envelope.AuthMethod(a))
			}
			if len(auth) == 0 {
				auth = []envelope.AuthMethod{envelope.AuthEmailToken}
			}
		}
		role := envelope.SignerRoleSign
		if strings.EqualFold(s.Role, "testemunha") || strings.EqualFold(s.Role, "witness") {
			role = envelope.SignerRoleWitness
		}
		out = append(out, envelope.Signer{
			SignerID:      s.ID,
			Name:          s.Name,
			Email:         s.Email,
			PhoneNumber:   s.PhoneNumber,
			Documentation: s.Documentation,
			Birthday:      s.Birthday,
			Role:          role,
			Auth:          auth,
			Status:        envelope.SignerStatusPending,
		})
	}
	return out
}

func envelopeName(c *clients.ContractDTO) string {
	if c.DisplayID != "" {
		return "Contrato " + c.DisplayID
	}
	return "Contrato " + c.ID
}

func DocumentRequest(contractID string, pdf []byte) clicksign.DocumentRequest {
	return clicksign.DocumentRequest{
		Filename:      fmt.Sprintf("contrato-%s.pdf", contractID),
		ContentBase64: "data:application/pdf;base64," + base64.StdEncoding.EncodeToString(pdf),
	}
}

func signerRequest(s envelope.Signer) clicksign.SignerRequest {
	return clicksign.SignerRequest{
		Name:             pkgvalidation.SanitizePersonName(s.Name),
		Email:            strings.TrimSpace(s.Email),
		PhoneNumber:      strings.TrimSpace(s.PhoneNumber),
		HasDocumentation: s.Documentation != "",
		Documentation:    strings.TrimSpace(s.Documentation),
		Birthday:         strings.TrimSpace(s.Birthday),
		Refusable:        true,
	}
}

// validateSignerForClicksign is the last-mile check before we hit the
// Clicksign API. The platform-wide rules live in pkg/validation — duplicate
// them here only to add fields specific to the Clicksign POST shape (Email).
//
// All upstream entry points (toca-auth UpdateProfile, toca-deal AddSigner)
// already run the same name rules, so reaching this with an invalid name
// means a record predates the validation or came in through a path we
// haven't blindado yet. Failing fast here keeps API quota intact and
// surfaces a precise error in the log.
func validateSignerForClicksign(req clicksign.SignerRequest) error {
	if err := pkgvalidation.ValidateFullPersonName(req.Name, "name"); err != nil {
		return err
	}
	if req.Email == "" {
		return fmt.Errorf("email is empty")
	}
	return nil
}

func docRel(id string) *clicksign.RequirementRel {
	return &clicksign.RequirementRel{Data: clicksign.RequirementRelData{Type: "documents", ID: id}}
}

func signerRel(id string) *clicksign.RequirementRel {
	return &clicksign.RequirementRel{Data: clicksign.RequirementRelData{Type: "signers", ID: id}}
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// expandAuthMethods turns our internal AuthMethod list into the flat list of
// Clicksign `auth` strings that need separate provide_evidence requirements.
//
// Most methods are 1:1; "selfie+document" is the special case — Clicksign has
// no combined token for it, so we emit BOTH `selfie` AND `official_document`
// as separate requirements (the signer must satisfy both).
//
// Duplicates are dropped so the operator selecting overlapping methods (e.g.
// `selfie` + `selfie+document`) doesn't create redundant requirements.
func expandAuthMethods(methods []envelope.AuthMethod) []string {
	out := make([]string, 0, len(methods))
	seen := map[string]bool{}
	add := func(v string) {
		if v == "" || seen[v] {
			return
		}
		seen[v] = true
		out = append(out, v)
	}
	for _, m := range methods {
		switch m {
		case envelope.AuthEmailToken:
			add("email")
		case envelope.AuthWhatsApp:
			add("whatsapp")
		case envelope.AuthSMS:
			add("sms")
		case envelope.AuthSelfie:
			add("selfie")
		case envelope.AuthICPBrasil:
			add("icp_brasil")
		case envelope.AuthSelfiePlusDoc:
			add("selfie")
			add("official_document")
		}
	}
	return out
}
