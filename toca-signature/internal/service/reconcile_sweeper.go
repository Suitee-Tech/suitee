package service

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/oginoino/toca/toca-signature/internal/documenso"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

// DefaultReconcileSweepInterval é o intervalo padrão da varredura.
//
// Cinco minutos é curto o bastante para o operador não ficar esperando um
// contrato que já foi assinado, e longo o bastante para não martelar a API do
// provedor (a varredura só toca envelopes sem atualização há mais tempo que
// `staleAfter`, então na prática quase sempre não encontra nada).
const DefaultReconcileSweepInterval = 5 * time.Minute

// staleAfter é a idade mínima da última atualização para um envelope entrar na
// varredura. Evita competir com o caminho normal: um envelope recém-enviado
// ainda vai receber seus webhooks.
const staleAfter = 10 * time.Minute

// notFoundBackoffSteps evita martelar o provedor a cada 5 min quando um
// envelope remoto devolve 404 (ex.: deletado no Documenso), sem descartá-lo
// permanentemente caso o erro seja transitório.
var notFoundBackoffSteps = []time.Duration{
	15 * time.Minute,
	1 * time.Hour,
	6 * time.Hour,
	24 * time.Hour,
}

type notFoundBackoffEntry struct {
	attempts    int
	nextRetryAt time.Time
}

// ReconcileSweeper sincroniza com o provedor os envelopes que ficaram sem
// atualização.
//
// Existe porque depender só de webhook não é suficiente. A entrega do provedor
// pode atrasar ou se perder — em produção `signature.webhook_events` estava
// vazio e um envelope já finalizado seguia como RUNNING do nosso lado, deixando
// o contrato preso em PENDING_SIGNATURE sem ninguém perceber. Até então a única
// forma de sincronizar era o operador clicar "Sincronizar" na tela, envelope por
// envelope.
//
// A varredura reusa o MESMO Reconcile do botão: não há uma segunda noção de
// sincronização para divergir da primeira.
type ReconcileSweeper struct {
	svc      *EnvelopeService
	repo     envelope.Repository
	interval time.Duration
	batch    int
	now      func() time.Time

	mu       sync.Mutex
	notFound map[string]notFoundBackoffEntry
}

// NewReconcileSweeper monta a varredura. `interval` <= 0 usa o padrão.
func NewReconcileSweeper(svc *EnvelopeService, repo envelope.Repository, interval time.Duration) *ReconcileSweeper {
	if interval <= 0 {
		interval = ReconcileSweepIntervalFromEnv()
	}
	return &ReconcileSweeper{
		svc:      svc,
		repo:     repo,
		interval: interval,
		batch:    50,
		now:      time.Now,
		notFound: make(map[string]notFoundBackoffEntry),
	}
}

func (w *ReconcileSweeper) shouldSkipNotFound(envID string, now time.Time) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	entry, ok := w.notFound[envID]
	return ok && now.Before(entry.nextRetryAt)
}

func (w *ReconcileSweeper) recordNotFound(envID string, now time.Time) time.Duration {
	w.mu.Lock()
	defer w.mu.Unlock()
	entry := w.notFound[envID]
	stepIdx := entry.attempts
	if stepIdx >= len(notFoundBackoffSteps) {
		stepIdx = len(notFoundBackoffSteps) - 1
	}
	delay := notFoundBackoffSteps[stepIdx]
	w.notFound[envID] = notFoundBackoffEntry{
		attempts:    entry.attempts + 1,
		nextRetryAt: now.Add(delay),
	}
	return delay
}

func (w *ReconcileSweeper) clearNotFound(envID string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	delete(w.notFound, envID)
}

func isRemoteNotFound(err error) bool {
	var apiErr *documenso.APIError
	return errors.As(err, &apiErr) && apiErr.Status == http.StatusNotFound
}

// ReconcileSweepIntervalFromEnv lê o intervalo de
// SIGNATURE_RECONCILE_INTERVAL_MINUTES. Valor ausente, inválido ou <= 0 usa o
// padrão; a varredura pode ser desligada com 0 explícito em
// SIGNATURE_RECONCILE_ENABLED=false.
func ReconcileSweepIntervalFromEnv() time.Duration {
	raw := os.Getenv("SIGNATURE_RECONCILE_INTERVAL_MINUTES")
	if raw == "" {
		return DefaultReconcileSweepInterval
	}
	minutes, err := strconv.Atoi(raw)
	if err != nil || minutes <= 0 {
		return DefaultReconcileSweepInterval
	}
	return time.Duration(minutes) * time.Minute
}

// Run executa uma varredura e devolve quantos envelopes foram sincronizados.
//
// Exportado para permitir teste e uma execução sob demanda.
func (w *ReconcileSweeper) Run(ctx context.Context) int {
	now := w.now()
	if now == (time.Time{}) {
		now = time.Now()
	}
	stale, err := w.repo.ListStaleActive(ctx, now.Add(-staleAfter), w.batch)
	if err != nil {
		log.Printf("signature reconcile sweep: list stale envelopes: %v", err)
		return 0
	}

	synced := 0
	for _, env := range stale {
		if ctx.Err() != nil {
			return synced
		}
		if w.shouldSkipNotFound(env.ID, now) {
			continue
		}
		// Um envelope que falha não pode interromper os outros: o provedor
		// costuma falhar por instabilidade momentânea, e os demais seguem
		// precisando de sincronização.
		// Escopo de serviço: a varredura roda sem JWT, então leitura e escrita
		// precisam ir pelo pool service-role (a RLS esconderia a linha).
		if _, err := w.svc.ReconcileServiceScope(ctx, env.TenantID, env.ID); err != nil {
			if isRemoteNotFound(err) {
				delay := w.recordNotFound(env.ID, now)
				log.Printf("signature reconcile sweep: envelope %s (%s) retornou 404; próxima tentativa em %s: %v", env.ID, env.ExternalEnvelopeID, delay, err)
				continue
			}
			log.Printf("signature reconcile sweep: envelope %s (%s): %v", env.ID, env.ExternalEnvelopeID, err)
			continue
		}
		w.clearNotFound(env.ID)
		synced++
	}
	if synced > 0 {
		log.Printf("signature reconcile sweep: %d envelope(s) sincronizado(s) de %d", synced, len(stale))
	}
	return synced
}

// Start roda a varredura periodicamente até o contexto ser cancelado.
func (w *ReconcileSweeper) Start(ctx context.Context) {
	if os.Getenv("SIGNATURE_RECONCILE_ENABLED") == "false" {
		log.Println("signature reconcile sweep: desabilitado por SIGNATURE_RECONCILE_ENABLED=false")
		return
	}
	log.Printf("signature reconcile sweep: a cada %s", w.interval)

	// Primeira passada depois de um atraso curto: dá tempo de o serviço terminar
	// de subir antes de falar com o provedor.
	timer := time.NewTimer(30 * time.Second)
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			w.Run(ctx)
			timer.Reset(w.interval)
		}
	}
}
