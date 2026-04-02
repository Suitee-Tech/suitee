package lead

import "time"

type DistMethod string

const (
	DistMethodSequential  DistMethod = "sequential"
	DistMethodLoadBalance DistMethod = "load_balance"
	DistMethodWeighted    DistMethod = "weighted"
	DistMethodPriority    DistMethod = "priority"
)

type SLATierActions struct {
	RedirectNext         bool `json:"redirectNext" bson:"redirect_next"`
	AutoPauseBroker      bool `json:"autoPauseBroker" bson:"auto_pause_broker"`
	NotifyManager        bool `json:"notifyManager" bson:"notify_manager"`
	EscalateToSupervisor bool `json:"escalateToSupervisor" bson:"escalate_to_supervisor"`
	MarkAsUrgent         bool `json:"markAsUrgent" bson:"mark_as_urgent"`
}

type SLATier struct {
	ID           string         `json:"id" bson:"id"`
	Name         string         `json:"name" bson:"name"`
	Color        string         `json:"color" bson:"color"`
	TimeLimitMin int            `json:"timeLimitMin" bson:"time_limit_min"`
	MaxRetries   int            `json:"maxRetries" bson:"max_retries"`
	Actions      SLATierActions `json:"actions" bson:"actions"`
	AppliesTo    []string       `json:"appliesTo" bson:"applies_to"`
}

type EscalationStep struct {
	ID           string `json:"id" bson:"id"`
	AfterMinutes int    `json:"afterMinutes" bson:"after_minutes"`
	Action       string `json:"action" bson:"action"`
	Label        string `json:"label" bson:"label"`
}

type NotifChannel struct {
	ID          string `json:"id" bson:"id"`
	Name        string `json:"name" bson:"name"`
	Icon        string `json:"icon" bson:"icon"`
	Enabled     bool   `json:"enabled" bson:"enabled"`
	Description string `json:"description" bson:"description"`
}

type QualField struct {
	ID               string   `json:"id" bson:"id"`
	Label            string   `json:"label" bson:"label"`
	Type             string   `json:"type" bson:"type"`
	Required         bool     `json:"required" bson:"required"`
	Active           bool     `json:"active" bson:"active"`
	Options          []string `json:"options" bson:"options"`
	Placeholder      string   `json:"placeholder" bson:"placeholder"`
	HelpText         string   `json:"helpText" bson:"help_text"`
	ConditionalOn    *string  `json:"conditionalOn" bson:"conditional_on"`
	ConditionalValue *string  `json:"conditionalValue" bson:"conditional_value"`
}

type RouletteConfig struct {
	TenantID      string   `json:"tenant_id" bson:"tenant_id"`
	Enabled       bool     `json:"enabled" bson:"enabled"`
	ActiveBrokers []string `json:"active_brokers" bson:"active_brokers"`
	LastIndex     int      `json:"last_index" bson:"last_index"`
	UpdatedAt     time.Time `json:"updated_at" bson:"updated_at"`

	// Esteira (pipeline) → pool de corretores por etapa/status do lead.
	// Se uma etapa não estiver configurada (ou estiver vazia), cai no fallback ActiveBrokers.
	StageBrokerPools map[string][]string `json:"stage_broker_pools,omitempty" bson:"stage_broker_pools,omitempty"`
	// Índice de round-robin por etapa/status (para não misturar a rotação entre etapas).
	StageLastIndex map[string]int `json:"stage_last_index,omitempty" bson:"stage_last_index,omitempty"`

	// Rules & SLA
	DistMethod       DistMethod       `json:"distMethod" bson:"dist_method"`
	RespectSpecialty bool             `json:"respectSpecialty" bson:"respect_specialty"`
	RespectRegion    bool             `json:"respectRegion" bson:"respect_region"`
	RespectSchedule  bool             `json:"respectSchedule" bson:"respect_schedule"`
	AutoCapLimit     bool             `json:"autoCapLimit" bson:"auto_cap_limit"`
	SLATiers         []SLATier        `json:"slaTiers" bson:"sla_tiers"`
	Escalation       []EscalationStep `json:"escalation" bson:"escalation"`
	NotifChannels    []NotifChannel   `json:"notifChannels" bson:"notif_channels"`

	// Qualification Forms
	QualFields []QualField `json:"qualFields" bson:"qual_fields"`
}

type UpdateRouletteConfigDTO struct {
	Enabled       *bool     `json:"enabled"`
	ActiveBrokers []string `json:"active_brokers"`
	StageBrokerPools map[string][]string `json:"stage_broker_pools,omitempty"`
	
	DistMethod       *DistMethod       `json:"distMethod"`
	RespectSpecialty *bool             `json:"respectSpecialty"`
	RespectRegion    *bool             `json:"respectRegion"`
	RespectSchedule  *bool             `json:"respectSchedule"`
	AutoCapLimit     *bool             `json:"autoCapLimit"`
	SLATiers         []SLATier         `json:"slaTiers"`
	Escalation       []EscalationStep  `json:"escalation"`
	NotifChannels    []NotifChannel    `json:"notifChannels"`
	
	QualFields []QualField `json:"qualFields"`
}
