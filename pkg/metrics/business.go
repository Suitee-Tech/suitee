package metrics

import (
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

// Business metrics — product KPIs surfaced alongside infra metrics so the
// same Grafana stack answers both "is the system healthy?" and "is the
// product working?". Kept lock-free where possible; falls back to
// sync.Map for cardinality-keyed counters.
//
// Cardinality discipline: only attributes that are bounded by the product
// (deal stages, lead statuses, currency) become labels. tenant_id is a
// label only on gauges that operators want to slice (active deals,
// MRR) — never on counters/histograms where the long tail would blow up
// Prometheus storage.

var (
	// activeDealsByStage{stage, tenant_id} — current snapshot of deals in
	// each pipeline stage. Set by toca-deal periodically (or on each
	// transition). Used by leadership dashboards to track funnel volume.
	activeDealsByStage sync.Map // "tenant_id\x1fstage" -> *atomic.Int64

	// dealConversionsTotal{from_stage, to_stage} — every Deal status
	// transition. Builders compute lead_conversion_ratio off this.
	dealConversionsTotal sync.Map // "from\x1fto" -> *atomic.Uint64

	// leadStatusChangedTotal{from_status, to_status} — every Lead status
	// transition for funnel analytics.
	leadStatusChangedTotal sync.Map // "from\x1fto" -> *atomic.Uint64

	// rentalsCreatedTotal — counter of rentals materialised in
	// toca-financial. The denominator for MRR calculations.
	rentalsCreatedTotal atomic.Uint64

	// mrrCentsByTenant{tenant_id} — gauge holding the current monthly
	// recurring revenue (in BRL cents to avoid float ops in Go). Updated
	// by toca-financial when rentals are created/cancelled.
	mrrCentsByTenant sync.Map // tenant_id -> *atomic.Int64

	// timeToContractSeconds — histogram of how long it took for each
	// deal that reached the contract stage. p50/p90 surface team speed.
	timeToContractSeconds = newHistogram()

	// timeToConversionSeconds — histogram of the full Lead → Deal CONVERTED
	// trajectory. Slower-moving but more business-aligned than time-to-contract.
	timeToConversionSeconds = newHistogram()

	// invoicePaidTotal{type} — counter of invoices paid, sliced by type
	// (charge, commission, etc.). Useful for cash-flow tracking.
	invoicePaidTotal sync.Map // type -> *atomic.Uint64

	// commEmailSentTotal{category} — transactional emails actually submitted
	// to Resend, by beta category (lead_assigned, deal_updates, proposals,
	// appointments, recommendations, chat_reminders). Bounded cardinality.
	commEmailSentTotal sync.Map // category -> *atomic.Uint64

	// commEmailSkippedTotal{reason} — suppressions/skips by reason
	// (flag_off, optout, online, cooldown, no_email, dedup, send_failed).
	commEmailSkippedTotal sync.Map // reason -> *atomic.Uint64

	// commChatReminderCandidatesTotal — unread-chat candidates processed by
	// the reminder engine across ticks.
	commChatReminderCandidatesTotal atomic.Uint64

	// commChatReminderSentTotal — chat reminder emails actually dispatched.
	commChatReminderSentTotal atomic.Uint64

	// proposalFollowUpEnqueuedTotal — proposal follow-up reminders enqueued by
	// the toca-deal engine (§F6), by stage of the cadence.
	proposalFollowUpEnqueuedTotal atomic.Uint64

	// proposalFollowUpScannedTotal — deals scanned by the follow-up sweep.
	proposalFollowUpScannedTotal atomic.Uint64
)

// SetActiveDealsByStage updates the gauge of active deals for one
// (tenant_id, stage) combination. Callers should pass tenant_id as UUID
// string and stage as the lowercased status enum.
func SetActiveDealsByStage(tenantID, stage string, value int64) {
	if tenantID == "" || stage == "" {
		return
	}
	key := tenantID + "\x1f" + stage
	if v, ok := activeDealsByStage.Load(key); ok {
		v.(*atomic.Int64).Store(value)
		return
	}
	var n atomic.Int64
	n.Store(value)
	actual, loaded := activeDealsByStage.LoadOrStore(key, &n)
	if loaded {
		actual.(*atomic.Int64).Store(value)
	}
}

// IncDealConversion records one Deal status transition. from/to are the
// stage labels (lowercased). Pass empty strings to skip — guards against
// noisy increments from intermediate transient states.
func IncDealConversion(from, to string) {
	if from == "" || to == "" || from == to {
		return
	}
	incEventCounter(&dealConversionsTotal, from+"\x1f"+to)
}

// IncLeadStatusChanged records one Lead status transition.
func IncLeadStatusChanged(from, to string) {
	if from == "" || to == "" || from == to {
		return
	}
	incEventCounter(&leadStatusChangedTotal, from+"\x1f"+to)
}

// IncRentalCreated is called once per Rental insert in toca-financial.
func IncRentalCreated() {
	rentalsCreatedTotal.Add(1)
}

// SetMRRCents updates the MRR gauge for one tenant. Pass the integer
// amount in BRL cents so the metric value stays exact (Prometheus parses
// floats anyway, but cents-as-int avoids accumulated rounding when
// summing).
func SetMRRCents(tenantID string, cents int64) {
	if tenantID == "" {
		return
	}
	if v, ok := mrrCentsByTenant.Load(tenantID); ok {
		v.(*atomic.Int64).Store(cents)
		return
	}
	var n atomic.Int64
	n.Store(cents)
	actual, loaded := mrrCentsByTenant.LoadOrStore(tenantID, &n)
	if loaded {
		actual.(*atomic.Int64).Store(cents)
	}
}

// ObserveTimeToContract records how long it took for the Deal to reach
// the contract stage. Called by toca-deal when a Deal transitions into
// the CONTRACT status — the duration is now() - deal.created_at.
func ObserveTimeToContract(d time.Duration) {
	if d <= 0 {
		return
	}
	timeToContractSeconds.observe(d)
}

// ObserveTimeToConversion records the full lead-to-converted lifecycle.
func ObserveTimeToConversion(d time.Duration) {
	if d <= 0 {
		return
	}
	timeToConversionSeconds.observe(d)
}

// IncInvoicePaid counts paid invoices by type ("charge"|"commission"|...).
func IncInvoicePaid(invoiceType string) {
	if invoiceType == "" {
		invoiceType = "unknown"
	}
	incEventCounter(&invoicePaidTotal, invoiceType)
}

// IncEmailSent counts a transactional email actually submitted to Resend.
func IncEmailSent(category string) {
	if category == "" {
		category = "unknown"
	}
	incEventCounter(&commEmailSentTotal, category)
}

// IncEmailSkipped counts a suppressed/skipped transactional email by reason.
func IncEmailSkipped(reason string) {
	if reason == "" {
		reason = "unknown"
	}
	incEventCounter(&commEmailSkippedTotal, reason)
}

// AddChatReminderCandidates accumulates unread-chat candidates processed.
func AddChatReminderCandidates(n uint64) {
	commChatReminderCandidatesTotal.Add(n)
}

// IncChatReminderSent counts a dispatched chat reminder email.
func IncChatReminderSent() {
	commChatReminderSentTotal.Add(1)
}

// AddProposalFollowUpEnqueued accumulates proposal follow-up reminders
// enqueued by the toca-deal engine (§F6). Each reminder is one group
// (proposal + stage), so the counter measures groups dispatched — not ticks.
func AddProposalFollowUpEnqueued(n uint64) {
	proposalFollowUpEnqueuedTotal.Add(n)
}

// AddProposalFollowUpScanned accumulates deals scanned by the follow-up sweep.
func AddProposalFollowUpScanned(n uint64) {
	proposalFollowUpScannedTotal.Add(n)
}

// writeBusinessMetrics emits the business series in Prometheus text format.
// Called by the main Handler so all business KPIs ship on the same
// /metrics endpoint as the infra ones.
func writeBusinessMetrics(write func(string)) {
	write("# HELP active_deals_by_stage Current number of non-deleted deals per (tenant, pipeline stage).\n")
	write("# TYPE active_deals_by_stage gauge\n")
	activeDealsByStage.Range(func(k, v interface{}) bool {
		key := k.(string)
		var tenant, stage string
		_, _ = fmt.Sscanf(key, "%[^\x1f]\x1f%s", &tenant, &stage)
		// Sscanf with separator is unreliable; do it by hand.
		for i := 0; i < len(key); i++ {
			if key[i] == 0x1f {
				tenant = key[:i]
				stage = key[i+1:]
				break
			}
		}
		val := v.(*atomic.Int64).Load()
		write(fmt.Sprintf("active_deals_by_stage{tenant_id=\"%s\",stage=\"%s\"} %d\n",
			escapeLabelValue(tenant), escapeLabelValue(stage), val))
		return true
	})

	write("# HELP deal_conversions_total Counter of deal status transitions.\n")
	write("# TYPE deal_conversions_total counter\n")
	dealConversionsTotal.Range(func(k, v interface{}) bool {
		key := k.(string)
		var from, to string
		for i := 0; i < len(key); i++ {
			if key[i] == 0x1f {
				from = key[:i]
				to = key[i+1:]
				break
			}
		}
		n := v.(*atomic.Uint64).Load()
		write(fmt.Sprintf("deal_conversions_total{from_stage=\"%s\",to_stage=\"%s\"} %d\n",
			escapeLabelValue(from), escapeLabelValue(to), n))
		return true
	})

	write("# HELP lead_status_changed_total Counter of lead status transitions.\n")
	write("# TYPE lead_status_changed_total counter\n")
	leadStatusChangedTotal.Range(func(k, v interface{}) bool {
		key := k.(string)
		var from, to string
		for i := 0; i < len(key); i++ {
			if key[i] == 0x1f {
				from = key[:i]
				to = key[i+1:]
				break
			}
		}
		n := v.(*atomic.Uint64).Load()
		write(fmt.Sprintf("lead_status_changed_total{from_status=\"%s\",to_status=\"%s\"} %d\n",
			escapeLabelValue(from), escapeLabelValue(to), n))
		return true
	})

	write("# HELP rentals_created_total Total Rentals materialised by toca-financial since process start.\n")
	write("# TYPE rentals_created_total counter\n")
	write(fmt.Sprintf("rentals_created_total %d\n", rentalsCreatedTotal.Load()))

	write("# HELP mrr_cents Current Monthly Recurring Revenue in BRL cents, per tenant.\n")
	write("# TYPE mrr_cents gauge\n")
	mrrCentsByTenant.Range(func(k, v interface{}) bool {
		tenant := k.(string)
		val := v.(*atomic.Int64).Load()
		write(fmt.Sprintf("mrr_cents{tenant_id=\"%s\"} %d\n", escapeLabelValue(tenant), val))
		return true
	})

	writeHistogram(write, "time_to_contract_seconds", "Seconds elapsed between Deal creation and CONTRACT stage.", timeToContractSeconds, nil)
	writeHistogram(write, "time_to_conversion_seconds", "Seconds elapsed between Deal creation and CONVERTED stage.", timeToConversionSeconds, nil)

	write("# HELP invoice_paid_total Counter of paid invoices by type.\n")
	write("# TYPE invoice_paid_total counter\n")
	invoicePaidTotal.Range(func(k, v interface{}) bool {
		invType := k.(string)
		n := v.(*atomic.Uint64).Load()
		write(fmt.Sprintf("invoice_paid_total{type=\"%s\"} %d\n", escapeLabelValue(invType), n))
		return true
	})

	write("# HELP comm_email_sent_total Transactional emails submitted to Resend by category.\n")
	write("# TYPE comm_email_sent_total counter\n")
	commEmailSentTotal.Range(func(k, v interface{}) bool {
		write(fmt.Sprintf("comm_email_sent_total{category=\"%s\"} %d\n", escapeLabelValue(k.(string)), v.(*atomic.Uint64).Load()))
		return true
	})

	write("# HELP comm_email_skipped_total Suppressed or skipped transactional emails by reason.\n")
	write("# TYPE comm_email_skipped_total counter\n")
	commEmailSkippedTotal.Range(func(k, v interface{}) bool {
		write(fmt.Sprintf("comm_email_skipped_total{reason=\"%s\"} %d\n", escapeLabelValue(k.(string)), v.(*atomic.Uint64).Load()))
		return true
	})

	write("# HELP comm_chat_reminder_candidates_total Unread-chat candidates processed by the reminder engine.\n")
	write("# TYPE comm_chat_reminder_candidates_total counter\n")
	write(fmt.Sprintf("comm_chat_reminder_candidates_total %d\n", commChatReminderCandidatesTotal.Load()))

	write("# HELP comm_chat_reminder_sent_total Chat reminder emails dispatched.\n")
	write("# TYPE comm_chat_reminder_sent_total counter\n")
	write(fmt.Sprintf("comm_chat_reminder_sent_total %d\n", commChatReminderSentTotal.Load()))

	write("# HELP proposal_followup_scanned_total Deals scanned by the proposal follow-up sweep.\n")
	write("# TYPE proposal_followup_scanned_total counter\n")
	write(fmt.Sprintf("proposal_followup_scanned_total %d\n", proposalFollowUpScannedTotal.Load()))

	write("# HELP proposal_followup_enqueued_total Proposal follow-up reminders enqueued by group (proposal + stage).\n")
	write("# TYPE proposal_followup_enqueued_total counter\n")
	write(fmt.Sprintf("proposal_followup_enqueued_total %d\n", proposalFollowUpEnqueuedTotal.Load()))
}
