package metrics

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
)

var (
	requestCounts          sync.Map
	requestDuration        sync.Map
	circuitBreakerState    sync.Map
	dlqMessagesTotal       sync.Map
	outboxPublishErrors    sync.Map     // event_name -> *atomic.Uint64
	outboxFailedTotal      sync.Map     // event_name -> *atomic.Uint64 (events that hit MaxOutboxAttempts)
	outboxPendingGauge     atomic.Int64 // current pending rows in events.outbox_events
	outboxFailedGauge      atomic.Int64 // current FAILED rows in events.outbox_events
	dlqPendingGauge        atomic.Int64 // current rows in events.dlq_events without replayed_at
	reconciliationRuns     atomic.Uint64 // total proactive reconciliation sweeps completed
	reconciliationFixed    atomic.Uint64 // total projections re-applied across all runs
	reconciliationErrors   atomic.Uint64 // total per-row errors across all runs
	danglingLeadRefs       atomic.Int64  // deals whose owner_id/customer_id no longer resolves to crm.leads
)

var buckets = []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5}

type labels struct {
	service string
	method  string
	path    string
	status  string
}

func (l labels) key() string {
	return l.service + "\x1f" + l.method + "\x1f" + l.path + "\x1f" + l.status
}

type histogram struct {
	counts []atomic.Uint64
	sumNS  atomic.Uint64
	total  atomic.Uint64
}

func newHistogram() *histogram {
	h := &histogram{
		counts: make([]atomic.Uint64, len(buckets)+1),
	}
	return h
}

func (h *histogram) observe(d time.Duration) {
	ns := uint64(d.Nanoseconds())
	h.sumNS.Add(ns)
	h.total.Add(1)

	sec := float64(d) / float64(time.Second)
	i := sort.SearchFloat64s(buckets, sec)
	if i >= len(buckets) {
		i = len(buckets)
	}
	h.counts[i].Add(1)
}

func GinMiddleware(service string) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		d := time.Since(start)

		path := c.FullPath()
		if path == "" {
			path = c.Request.URL.Path
		}
		l := labels{
			service: service,
			method:  c.Request.Method,
			path:    path,
			status:  strconv.Itoa(c.Writer.Status()),
		}

		key := l.key()
		if v, ok := requestCounts.Load(key); ok {
			v.(*atomic.Uint64).Add(1)
		} else {
			var n atomic.Uint64
			n.Store(1)
			actual, loaded := requestCounts.LoadOrStore(key, &n)
			if loaded {
				actual.(*atomic.Uint64).Add(1)
			}
		}

		if v, ok := requestDuration.Load(key); ok {
			v.(*histogram).observe(d)
		} else {
			h := newHistogram()
			h.observe(d)
			actual, loaded := requestDuration.LoadOrStore(key, h)
			if loaded {
				actual.(*histogram).observe(d)
			}
		}
	}
}

func Handler() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Content-Type", "text/plain; version=0.0.4")
		c.Status(http.StatusOK)

		_, _ = c.Writer.WriteString("# HELP http_requests_total Total number of HTTP requests processed.\n")
		_, _ = c.Writer.WriteString("# TYPE http_requests_total counter\n")
		requestCounts.Range(func(k, v interface{}) bool {
			lbl := parseLabels(k.(string))
			n := v.(*atomic.Uint64).Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("http_requests_total%s %d\n", formatLabels(lbl, nil), n))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP http_request_duration_seconds HTTP request duration in seconds.\n")
		_, _ = c.Writer.WriteString("# TYPE http_request_duration_seconds histogram\n")
		requestDuration.Range(func(k, v interface{}) bool {
			lbl := parseLabels(k.(string))
			h := v.(*histogram)

			var cum uint64
			for i := 0; i < len(buckets); i++ {
				cum += h.counts[i].Load()
				le := strconv.FormatFloat(buckets[i], 'f', -1, 64)
				_, _ = c.Writer.WriteString(fmt.Sprintf("http_request_duration_seconds_bucket%s %d\n", formatLabels(lbl, map[string]string{"le": le}), cum))
			}
			cum += h.counts[len(buckets)].Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("http_request_duration_seconds_bucket%s %d\n", formatLabels(lbl, map[string]string{"le": "+Inf"}), cum))

			sum := float64(h.sumNS.Load()) / float64(time.Second)
			total := h.total.Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("http_request_duration_seconds_sum%s %s\n", formatLabels(lbl, nil), strconv.FormatFloat(sum, 'f', -1, 64)))
			_, _ = c.Writer.WriteString(fmt.Sprintf("http_request_duration_seconds_count%s %d\n", formatLabels(lbl, nil), total))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP circuit_breaker_state Current circuit breaker state: 0=closed,1=half_open,2=open.\n")
		_, _ = c.Writer.WriteString("# TYPE circuit_breaker_state gauge\n")
		circuitBreakerState.Range(func(k, v interface{}) bool {
			client := k.(string)
			state := v.(*atomic.Int64).Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("circuit_breaker_state{client=\"%s\"} %d\n", escapeLabelValue(client), state))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP rabbitmq_dlq_messages_total Total DLQ messages persisted by the DLQ consumer.\n")
		_, _ = c.Writer.WriteString("# TYPE rabbitmq_dlq_messages_total counter\n")
		dlqMessagesTotal.Range(func(k, v interface{}) bool {
			event := k.(string)
			n := v.(*atomic.Uint64).Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("rabbitmq_dlq_messages_total{event=\"%s\"} %d\n", escapeLabelValue(event), n))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP events_outbox_publish_errors_total Total publish failures observed by the outbox drainer (each retry increments).\n")
		_, _ = c.Writer.WriteString("# TYPE events_outbox_publish_errors_total counter\n")
		outboxPublishErrors.Range(func(k, v interface{}) bool {
			event := k.(string)
			n := v.(*atomic.Uint64).Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("events_outbox_publish_errors_total{event=\"%s\"} %d\n", escapeLabelValue(event), n))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP events_outbox_failed_total Total outbox events that exhausted their retry budget (status=FAILED).\n")
		_, _ = c.Writer.WriteString("# TYPE events_outbox_failed_total counter\n")
		outboxFailedTotal.Range(func(k, v interface{}) bool {
			event := k.(string)
			n := v.(*atomic.Uint64).Load()
			_, _ = c.Writer.WriteString(fmt.Sprintf("events_outbox_failed_total{event=\"%s\"} %d\n", escapeLabelValue(event), n))
			return true
		})

		_, _ = c.Writer.WriteString("# HELP events_outbox_pending Current number of events in events.outbox_events with status='PENDING' (refreshed each drainer cycle).\n")
		_, _ = c.Writer.WriteString("# TYPE events_outbox_pending gauge\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("events_outbox_pending %d\n", outboxPendingGauge.Load()))

		_, _ = c.Writer.WriteString("# HELP events_outbox_failed_gauge Current number of events in events.outbox_events with status='FAILED' (refreshed each drainer cycle).\n")
		_, _ = c.Writer.WriteString("# TYPE events_outbox_failed_gauge gauge\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("events_outbox_failed_gauge %d\n", outboxFailedGauge.Load()))

		_, _ = c.Writer.WriteString("# HELP events_dlq_pending Current number of unprocessed rows in events.dlq_events (replayed_at IS NULL).\n")
		_, _ = c.Writer.WriteString("# TYPE events_dlq_pending gauge\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("events_dlq_pending %d\n", dlqPendingGauge.Load()))

		_, _ = c.Writer.WriteString("# HELP reconciliation_runs_total Proactive reconciliation sweeps completed by the service.\n")
		_, _ = c.Writer.WriteString("# TYPE reconciliation_runs_total counter\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("reconciliation_runs_total %d\n", reconciliationRuns.Load()))

		_, _ = c.Writer.WriteString("# HELP reconciliation_projections_fixed_total Projections re-applied across all reconciliation sweeps (drift detected and healed).\n")
		_, _ = c.Writer.WriteString("# TYPE reconciliation_projections_fixed_total counter\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("reconciliation_projections_fixed_total %d\n", reconciliationFixed.Load()))

		_, _ = c.Writer.WriteString("# HELP reconciliation_errors_total Per-row errors observed during reconciliation sweeps.\n")
		_, _ = c.Writer.WriteString("# TYPE reconciliation_errors_total counter\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("reconciliation_errors_total %d\n", reconciliationErrors.Load()))

		_, _ = c.Writer.WriteString("# HELP dangling_lead_refs Current count of non-deleted deals whose owner_id or customer_id does not resolve to an active crm.leads row.\n")
		_, _ = c.Writer.WriteString("# TYPE dangling_lead_refs gauge\n")
		_, _ = c.Writer.WriteString(fmt.Sprintf("dangling_lead_refs %d\n", danglingLeadRefs.Load()))
	}
}

func SetCircuitBreakerState(client string, state int64) {
	if client == "" {
		return
	}

	if v, ok := circuitBreakerState.Load(client); ok {
		v.(*atomic.Int64).Store(state)
		return
	}

	var n atomic.Int64
	n.Store(state)
	actual, loaded := circuitBreakerState.LoadOrStore(client, &n)
	if loaded {
		actual.(*atomic.Int64).Store(state)
	}
}

func IncDLQMessagesTotal(event string) {
	if event == "" {
		return
	}

	if v, ok := dlqMessagesTotal.Load(event); ok {
		v.(*atomic.Uint64).Add(1)
		return
	}

	var n atomic.Uint64
	n.Store(1)
	actual, loaded := dlqMessagesTotal.LoadOrStore(event, &n)
	if loaded {
		actual.(*atomic.Uint64).Add(1)
	}
}

// IncOutboxPublishError increments the per-event counter of publish attempts
// that failed during outbox drain. Called by pkg/events on every failure
// before the row is rescheduled with backoff.
func IncOutboxPublishError(event string) {
	incEventCounter(&outboxPublishErrors, event)
}

// IncOutboxFailed increments the per-event counter of outbox rows that
// exhausted their retry budget (transitioned to status='FAILED'). A non-zero
// rate here is an operator alarm — the underlying issue needs investigation
// before manual replay.
func IncOutboxFailed(event string) {
	incEventCounter(&outboxFailedTotal, event)
}

// SetOutboxPending updates the gauge of currently pending outbox rows.
// Called from the drainer each cycle so /metrics reflects backlog without
// requiring Prometheus to query Postgres directly.
func SetOutboxPending(value int64) {
	outboxPendingGauge.Store(value)
}

// SetOutboxFailedGauge updates the gauge of FAILED outbox rows.
func SetOutboxFailedGauge(value int64) {
	outboxFailedGauge.Store(value)
}

// SetDLQPending updates the gauge of un-replayed rows in events.dlq_events.
func SetDLQPending(value int64) {
	dlqPendingGauge.Store(value)
}

// IncReconciliationRun is called once per reconciliation sweep completion.
func IncReconciliationRun() {
	reconciliationRuns.Add(1)
}

// AddReconciliationFixed records how many projections were healed in a
// single sweep. Pass 0 when a sweep finds nothing to fix.
func AddReconciliationFixed(delta uint64) {
	if delta == 0 {
		return
	}
	reconciliationFixed.Add(delta)
}

// AddReconciliationErrors records per-row errors observed in a sweep.
// Top-level errors that abort the sweep before iterating rows are logged
// instead.
func AddReconciliationErrors(delta uint64) {
	if delta == 0 {
		return
	}
	reconciliationErrors.Add(delta)
}

// SetDanglingLeadRefs sets the gauge to the current sweep count.
// Soft-FK detection in toca-deal: detected deals where owner_id or
// customer_id no longer maps to an active crm.leads row.
func SetDanglingLeadRefs(value int64) {
	danglingLeadRefs.Store(value)
}

func incEventCounter(store *sync.Map, event string) {
	if event == "" {
		return
	}
	if v, ok := store.Load(event); ok {
		v.(*atomic.Uint64).Add(1)
		return
	}
	var n atomic.Uint64
	n.Store(1)
	actual, loaded := store.LoadOrStore(event, &n)
	if loaded {
		actual.(*atomic.Uint64).Add(1)
	}
}

func parseLabels(key string) labels {
	parts := strings.Split(key, "\x1f")
	if len(parts) != 4 {
		return labels{}
	}
	return labels{
		service: parts[0],
		method:  parts[1],
		path:    parts[2],
		status:  parts[3],
	}
}

func formatLabels(l labels, extra map[string]string) string {
	m := map[string]string{
		"service": l.service,
		"method":  l.method,
		"path":    l.path,
		"status":  l.status,
	}
	for k, v := range extra {
		m[k] = v
	}

	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var b strings.Builder
	b.WriteString("{")
	for i, k := range keys {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString(k)
		b.WriteString("=\"")
		b.WriteString(escapeLabelValue(m[k]))
		b.WriteString("\"")
	}
	b.WriteString("}")
	return b.String()
}

func escapeLabelValue(v string) string {
	v = strings.ReplaceAll(v, "\\", "\\\\")
	v = strings.ReplaceAll(v, "\n", "\\n")
	v = strings.ReplaceAll(v, "\"", "\\\"")
	return v
}
