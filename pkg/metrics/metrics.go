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
	requestCounts       sync.Map
	requestDuration     sync.Map
	circuitBreakerState sync.Map
	dlqMessagesTotal    sync.Map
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
	if extra != nil {
		for k, v := range extra {
			m[k] = v
		}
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
