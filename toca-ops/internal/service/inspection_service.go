package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"path"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/pdf"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
)

// Bucket dedicado para uploads de vistoria. Configurável via env quando
// o tenant quiser overwrite; default mantém todas as vistorias num só
// lugar com path prefix por tenant_id (isolamento via prefixo, não
// bucket — política replicada via storage.IsPrivate=true).
const InspectionBucket = "toca-inspections"

// ErrFindingNotFound indica que o finding_id do path não existe na
// inspection. Handler mapeia para 404.
var ErrFindingNotFound = errors.New("finding not found in inspection")

// ErrTooManyPhotos protege o handler contra abuse: o issue #440 limita
// a 5 fotos por request para evitar OOM e mantém latência razoável
// (cada foto consome ~50ms de CPU em resize).
var ErrTooManyPhotos = errors.New("max 5 photos per upload request")

type InspectionService struct {
	repo     inspection.Repository
	eventBus events.EventBus
	// storage é wirado via WithStorage. Quando nil, UploadFindingPhotos
	// devolve erro claro — o resto do service segue funcionando.
	storage storage.Service
	// pdfRenderer é wirado via WithPDFRenderer (#435). Quando nil ou
	// NoopRenderer, GenerateLaudoPDF devolve ErrPDFRendererUnavailable.
	pdfRenderer pdf.Renderer
}

func NewInspectionService(repo inspection.Repository, eventBus events.EventBus) *InspectionService {
	return &InspectionService{repo: repo, eventBus: eventBus}
}

// WithStorage wires the storage backend used by upload-related methods.
// Optional: tests sem storage só pulam UploadFindingPhotos (não há
// outro consumer hoje).
func (s *InspectionService) WithStorage(st storage.Service) *InspectionService {
	s.storage = st
	return s
}

// WithPDFRenderer wires the HTML→PDF renderer usado pela geração de
// laudo (#435). Opcional — sem ele, GenerateLaudoPDF falha com erro
// descritivo e o operador continua podendo anexar ReportURL manual.
func (s *InspectionService) WithPDFRenderer(r pdf.Renderer) *InspectionService {
	s.pdfRenderer = r
	return s
}

// Create persists a new inspection (typically Status=Agendada) and emits
// InspectionScheduledEvent so toca-deal can pin the inspection id on the
// Contract and toca-comm can notify the parties.
func (s *InspectionService) Create(ctx context.Context, insp *inspection.Inspection) error {
	if insp.PropertyID == "" {
		return fmt.Errorf("property_id is required")
	}
	if err := inspection.ValidateType(insp.Type); err != nil {
		return err
	}
	insp.Type = inspection.NormalizeType(insp.Type)
	if err := s.repo.Create(ctx, insp); err != nil {
		return err
	}
	s.publishScheduled(ctx, insp)
	return nil
}

// CreateScheduled is the entry point for cross-service subscribers (e.g.
// the deal.contract.signed handler) that need a deterministic id so that
// reentries from the broker collapse to the same inspection. Skips the
// repo write when the inspection already exists.
func (s *InspectionService) CreateScheduled(ctx context.Context, id string, insp *inspection.Inspection) error {
	if id != "" {
		existing, err := s.repo.GetByID(ctx, id)
		if err == nil && existing != nil {
			return nil // idempotent — broker redelivery
		}
		insp.ID = id
	}
	return s.Create(ctx, insp)
}

func (s *InspectionService) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	insp, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	return insp, nil
}

// Update persists edits. When the transition takes the inspection to
// Concluída with a ReportURL set, fires InspectionCompletedEvent — the
// laudo URL becomes the source for FASE 3's Document creation and the
// closing signal for the termination gate.
func (s *InspectionService) Update(ctx context.Context, insp *inspection.Inspection) error {
	existing, err := s.repo.GetByID(ctx, insp.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("inspection not found")
	}
	if insp.Type != "" {
		if err := inspection.ValidateType(insp.Type); err != nil {
			return err
		}
		insp.Type = inspection.NormalizeType(insp.Type)
	}
	insp.TenantID = existing.TenantID
	insp.CreatedAt = existing.CreatedAt
	if err := s.repo.Update(ctx, insp); err != nil {
		return err
	}
	if existing.Status != inspection.StatusConcluida && insp.Status == inspection.StatusConcluida && insp.ReportURL != "" {
		if insp.CompletedDate == nil {
			now := time.Now()
			insp.CompletedDate = &now
		}
		s.publishCompleted(ctx, insp)
	}
	// Issue #439 — publish inspection.cancelled na transição
	// Agendada/EmAndamento → Cancelada. Subscribers (toca-deal,
	// toca-comm) limpam o inspection_id pinado no contrato e
	// notificam as partes. Mesmo "Cancelada → Cancelada" não
	// re-emite — guard de transição evita duplicate quando o
	// admin re-salva por engano.
	if existing.Status != inspection.StatusCancelada && insp.Status == inspection.StatusCancelada {
		s.publishCancelled(ctx, insp)
	}
	return nil
}

func (s *InspectionService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *InspectionService) List(ctx context.Context, f inspection.ListFilter) ([]*inspection.Inspection, int64, error) {
	return s.repo.List(ctx, f)
}

// RecordDeductions appends an EXIT-vistoria deduction list and publishes
// InspectionDeductionsRecordedEvent so toca-financial materializes a
// Charge against the security deposit for each line. Validates that the
// inspection is EXIT + Concluída — otherwise the deductions would be
// premature (no laudo to back them up).
//
// Idempotent at the consumer side: each deduction maps to a deterministic
// source_event_id keyed by (inspectionID, "deduction", index), so retries
// collapse via the unique index from FASE 1.
func (s *InspectionService) RecordDeductions(ctx context.Context, id string, deductions []inspection.Deduction) (*inspection.Inspection, error) {
	if len(deductions) == 0 {
		return nil, fmt.Errorf("at least one deduction is required")
	}
	insp, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	if insp.Type != inspection.TypeExit {
		return nil, fmt.Errorf("deductions are only valid on EXIT inspections (got %s)", insp.Type)
	}
	if insp.Status != inspection.StatusConcluida {
		return nil, fmt.Errorf("deductions require the inspection to be Concluída first")
	}
	// Append to any existing list — the operator may run this in batches.
	insp.Deductions = append(insp.Deductions, deductions...)
	insp.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, insp); err != nil {
		return nil, err
	}

	if s.eventBus != nil {
		total := 0.0
		lines := make([]contracts.DeductionLine, 0, len(deductions))
		for _, d := range deductions {
			total += d.Amount
			lines = append(lines, contracts.DeductionLine{
				Room:        d.Room,
				Description: d.Description,
				Amount:      d.Amount,
			})
		}
		evt := contracts.InspectionDeductionsRecordedEvent{
			EventIDVal: uuid.New().String(),
			Data: contracts.InspectionDeductionsRecordedEventPayload{
				InspectionID: insp.ID,
				TenantID:     insp.TenantID,
				ContractID:   insp.ContractID,
				Deductions:   lines,
				TotalAmount:  total,
				Timestamp:    time.Now().UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to publish inspection.deductions_recorded for id=%s: %v", insp.ID, err)
		}
	}

	return insp, nil
}

// FindingPhotoUpload representa uma foto pendente de processamento.
// Caller (handler) preenche RawBytes a partir do multipart form e o
// service cuida do resto: resize → upload → URL devolvida.
type FindingPhotoUpload struct {
	// FileName usado para gerar um nome único + extensão dentro do
	// bucket. Conteúdo do nome é sanitizado para evitar path traversal.
	FileName string
	// ContentType vindo do multipart header. Validado antes do resize
	// (precisa ser image/jpeg, image/png, image/webp).
	ContentType string
	// RawBytes é o blob da foto original. ProcessImage decoda + resize +
	// re-encoda como JPEG; bytes resultantes são o que sobe pro storage.
	RawBytes []byte
}

// UploadFindingPhotos processa e armazena fotos para uma Finding
// específica de uma Inspection. Issue #440 + #440-followup (thumbs).
//
// Caminho:
//  1. Carrega Inspection + valida tenant
//  2. EnsureIDs nas Findings (idempotente — popula IDs faltantes)
//  3. Localiza Finding por findingID; 404 quando não existe
//  4. Para cada upload:
//     - Valida content-type
//     - ProcessImage (resize 1920px/q85) — falha individual loga e segue
//     - Upload para bucket toca-inspections sob path tenants/{tenant_id}/inspections/{id}/{finding_id}/{uuid}.jpg
//     - Gera + upload de thumbnail (320px/q75) com sufixo _thumb.jpg
//       Falha do thumb não afeta a foto principal — fica vazio.
//     - Acumula URL pública no result
//  5. Atualiza Finding.Photos + Finding.Thumbnails (parallel arrays) e
//     persiste a Inspection
//  6. audit.Record com inspection_id, finding_id, foto count e actor
//
// UploadFindingPhotosResult espelha o que vai no response HTTP — URLs
// principais + thumbnail URLs em arrays parallel. Thumbnail vazio ("")
// num índice sinaliza fallback p/ Photos[i] no cliente.
type UploadFindingPhotosResult struct {
	URLs      []string
	Thumbnails []string
}

// Retorna a slice de URLs adicionadas (ordem preserva o input). Erros
// "totais" (storage nil, inspection não encontrada) interrompem a
// operação; erros "parciais" (uma foto falhou no decode/upload) são
// loggados mas as outras seguem.
func (s *InspectionService) UploadFindingPhotos(ctx context.Context, tenantID, inspectionID, findingID, actorID, actorName string, uploads []FindingPhotoUpload) (*UploadFindingPhotosResult, error) {
	if s.storage == nil {
		return nil, errors.New("storage service not configured")
	}
	if len(uploads) == 0 {
		return nil, errors.New("no photos in request")
	}
	if len(uploads) > 5 {
		return nil, ErrTooManyPhotos
	}

	insp, err := s.repo.GetByID(ctx, inspectionID)
	if err != nil {
		return nil, fmt.Errorf("load inspection: %w", err)
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	if tenantID != "" && insp.TenantID != "" && insp.TenantID != tenantID {
		// Cross-tenant blindado: não vaza existência da inspection.
		return nil, fmt.Errorf("inspection not found")
	}

	// Backfill de IDs antes de localizar — Findings legadas sem ID
	// ganham UUID no primeiro upload (idempotente).
	insp.Findings = inspection.EnsureIDs(insp.Findings)
	idx := inspection.FindFindingIndex(insp.Findings, findingID)
	if idx < 0 {
		return nil, ErrFindingNotFound
	}

	urls := make([]string, 0, len(uploads))
	thumbURLs := make([]string, 0, len(uploads))
	for i, up := range uploads {
		if !isAcceptedImageContentType(up.ContentType) {
			log.Printf("[inspection upload] skip photo #%d for finding %s: unsupported content type %q", i, findingID, up.ContentType)
			continue
		}
		processed, _, _, perr := storage.ProcessImage(up.RawBytes, storage.DefaultPhotoOptions)
		if perr != nil {
			// Falha de decode/resize de uma foto: log + skip; outras
			// fotos no mesmo request seguem.
			log.Printf("[inspection upload] skip photo #%d for finding %s: process error %v", i, findingID, perr)
			continue
		}

		// Path: tenants/{tenant_id}/inspections/{id}/{finding_id}/{uuid}.jpg
		// Tenant_id no prefixo permite policy de IAM/RLS por bucket
		// shared (tenant não enxerga pasta de outro) sem precisar de
		// um bucket por tenant — custoso no S3/Supabase.
		photoUUID := uuid.New().String()
		objectName := path.Join(
			"tenants", sanitize(tenantID),
			"inspections", sanitize(inspectionID),
			sanitize(findingID),
			photoUUID+".jpg",
		)
		url, uerr := s.storage.Upload(ctx, InspectionBucket, objectName, "image/jpeg", bytes.NewReader(processed))
		if uerr != nil {
			log.Printf("[inspection upload] storage upload failed for finding %s: %v", findingID, uerr)
			continue
		}

		// Thumbnail (320px JPEG q75) — gerado a partir dos bytes
		// ORIGINAIS (não do processed, que já foi shrinked para 1920px
		// — re-shrinkar quadrado quadrado seria custo extra sem ganho).
		// Issue #440 follow-up: thumbnails síncronos no upload.
		//
		// Stored sob nome <uuid>_thumb.jpg no mesmo prefixo, mantendo
		// o pair photo↔thumb encontrável via prefix listing.
		//
		// Falha do thumbnail NÃO derruba o upload da foto principal:
		// o frontend tem fallback graceful para Photos[i] quando
		// Thumbnails[i] está vazio. Log + thumb vazio.
		thumbProcessed, _, _, terr := storage.ProcessImage(up.RawBytes, storage.DefaultThumbnailOptions)
		var thumbURL string
		if terr != nil {
			log.Printf("[inspection upload] thumbnail process failed for finding %s photo %s: %v (continuing without thumb)", findingID, photoUUID, terr)
		} else {
			thumbObjectName := path.Join(
				"tenants", sanitize(tenantID),
				"inspections", sanitize(inspectionID),
				sanitize(findingID),
				photoUUID+"_thumb.jpg",
			)
			tURL, terr2 := s.storage.Upload(ctx, InspectionBucket, thumbObjectName, "image/jpeg", bytes.NewReader(thumbProcessed))
			if terr2 != nil {
				log.Printf("[inspection upload] thumbnail upload failed for finding %s photo %s: %v (continuing without thumb)", findingID, photoUUID, terr2)
			} else {
				thumbURL = tURL
			}
		}

		urls = append(urls, url)
		thumbURLs = append(thumbURLs, thumbURL) // parallel array; "" quando o thumb falhou
	}

	if len(urls) == 0 {
		return nil, errors.New("no photos were processed successfully")
	}

	insp.Findings[idx].Photos = append(insp.Findings[idx].Photos, urls...)
	// Garante que Thumbnails é parallel a Photos: alguns índices podem
	// ser "" quando a geração do thumb falhou, mas o slice tem o mesmo
	// length de Photos para preservar o mapeamento [i] → mesma foto.
	insp.Findings[idx].Thumbnails = append(insp.Findings[idx].Thumbnails, thumbURLs...)
	insp.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, insp); err != nil {
		return &UploadFindingPhotosResult{URLs: urls, Thumbnails: thumbURLs}, fmt.Errorf("persist photos: %w", err)
	}

	// Audit: registra ato administrativo. Photos URLs vão no Metadata
	// (não no Before/After) porque o storage path é diagnostic, não o
	// dado de negócio sendo alterado.
	// Conta thumbs que geraram sucesso (string vazia = falhou).
	thumbsOK := 0
	for _, t := range thumbURLs {
		if t != "" {
			thumbsOK++
		}
	}
	audit.Record(ctx, audit.Entry{
		Action:     "inspection.photos.uploaded",
		EntityType: "Inspection",
		EntityID:   insp.ID,
		Before:     map[string]any{"photo_count": len(insp.Findings[idx].Photos) - len(urls)},
		After:      map[string]any{"photo_count": len(insp.Findings[idx].Photos)},
		Metadata: map[string]any{
			"actor_id":      actorID,
			"actor_name":    actorName,
			"tenant_id":     tenantID,
			"inspection_id": insp.ID,
			"finding_id":    findingID,
			"new_urls":      urls,
			"new_thumb_urls": thumbURLs,
			"thumbs_persisted": thumbsOK,
			"requested":     len(uploads),
			"persisted":     len(urls),
		},
	})

	return &UploadFindingPhotosResult{URLs: urls, Thumbnails: thumbURLs}, nil
}

// isAcceptedImageContentType bate o content-type contra a whitelist do
// pipeline. Mantemos JPEG/PNG/WebP — formatos comuns de câmera mobile.
func isAcceptedImageContentType(ct string) bool {
	switch strings.ToLower(strings.TrimSpace(ct)) {
	case "image/jpeg", "image/jpg", "image/png", "image/webp":
		return true
	}
	return false
}

// sanitize remove caracteres que podem ser interpretados como path
// traversal pelo backend de storage. Aceita só hex/dash (UUID-like)
// + alfanumérico básico.
func sanitize(s string) string {
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'a' && c <= 'z',
			c >= 'A' && c <= 'Z',
			c >= '0' && c <= '9',
			c == '-' || c == '_':
			out = append(out, c)
		}
	}
	if len(out) == 0 {
		return "unknown"
	}
	return string(out)
}

// HasCompletedExit verifica se há vistoria de saída concluída com laudo para
// o contrato — pré-requisito para encerramento sem rescisão simplificada.
// Retorna (true, nil) somente quando existe ao menos uma EXIT em StatusConcluida
// com ReportURL preenchido.
func (s *InspectionService) HasCompletedExit(ctx context.Context, tenantID, contractID string) (bool, error) {
	if tenantID == "" || contractID == "" {
		return false, nil
	}
	list, _, err := s.repo.List(ctx, inspection.ListFilter{
		TenantID:   tenantID,
		ContractID: contractID,
		Type:       inspection.TypeExit,
		Limit:      50,
	})
	if err != nil {
		return false, err
	}
	for _, i := range list {
		if i == nil {
			continue
		}
		if i.Status == inspection.StatusConcluida && i.ReportURL != "" {
			return true, nil
		}
	}
	return false, nil
}

func (s *InspectionService) publishScheduled(ctx context.Context, i *inspection.Inspection) {
	if s.eventBus == nil {
		return
	}
	evt := contracts.InspectionScheduledEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.InspectionScheduledEventPayload{
			InspectionID:  i.ID,
			TenantID:      i.TenantID,
			PropertyID:    i.PropertyID,
			ContractID:    i.ContractID,
			Type:          i.Type,
			ScheduledDate: i.ScheduledDate.UTC().Format(time.RFC3339),
			InspectorID:   i.InspectorID,
			Timestamp:     time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish inspection.scheduled for id=%s: %v", i.ID, err)
	}
}

func (s *InspectionService) publishCompleted(ctx context.Context, i *inspection.Inspection) {
	if s.eventBus == nil {
		return
	}
	hasDamage := false
	for _, f := range i.Findings {
		if f.Condition != "" && f.Condition != inspection.ConditionBom {
			hasDamage = true
			break
		}
	}
	completedAt := ""
	if i.CompletedDate != nil {
		completedAt = i.CompletedDate.UTC().Format(time.RFC3339)
	}
	evt := contracts.InspectionCompletedEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.InspectionCompletedEventPayload{
			InspectionID:  i.ID,
			TenantID:      i.TenantID,
			PropertyID:    i.PropertyID,
			ContractID:    i.ContractID,
			Type:          i.Type,
			CompletedAt:   completedAt,
			ReportURL:     i.ReportURL,
			FindingsCount: len(i.Findings),
			HasDamage:     hasDamage,
			Timestamp:     time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish inspection.completed for id=%s: %v", i.ID, err)
	}
}

// publishCancelled emite inspection.cancelled na transição para
// Cancelada. Issue #439. Mantém o mesmo pattern dos demais
// publishers — best-effort com log, não bloqueia o caller.
//
// Reason é capturado do campo Notes da inspection (operador
// costuma escrever o motivo lá ao cancelar). Quando Notes está
// vazio, deixamos Reason="" — frontend renderiza "Cancelada pelo
// operador" como fallback.
func (s *InspectionService) publishCancelled(ctx context.Context, i *inspection.Inspection) {
	if s.eventBus == nil {
		return
	}
	cancelledAt := time.Now().UTC().Format(time.RFC3339)
	evt := contracts.InspectionCancelledEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.InspectionCancelledEventPayload{
			InspectionID: i.ID,
			TenantID:     i.TenantID,
			PropertyID:   i.PropertyID,
			ContractID:   i.ContractID,
			Type:         i.Type,
			Reason:       i.Notes,
			CancelledAt:  cancelledAt,
			Timestamp:    cancelledAt,
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish inspection.cancelled for id=%s: %v", i.ID, err)
	}
}
