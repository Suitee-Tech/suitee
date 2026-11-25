-- Migration: comm.whatsapp_session_events
-- Registra o histórico de mudanças de estado das sessões WhatsApp/OpenWA por tenant.
-- Cada linha é imutável (append-only). Não substitui comm.whatsapp_sessions (estado atual).
--
-- event_type possíveis:
--   connected       → sessão autenticada com sucesso
--   disconnected    → sessão encerrada (logout manual ou timeout)
--   qr_generated    → QR emitido (tenant ainda não escaneou)
--   failed          → falha ao conectar / sessão expirada
--   deleted         → tenant removeu a sessão manualmente via UI
--   starting        → sessão iniciando (aguardando QR ou reconexão)

CREATE TABLE IF NOT EXISTS comm.whatsapp_session_events (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT        NOT NULL,
    session_id  TEXT        NOT NULL,  -- sessionName no OpenWA = tenantID (1:1)
    event_type  TEXT        NOT NULL,  -- 'connected' | 'disconnected' | 'qr_generated' | 'failed' | 'deleted' | 'starting'
    status_raw  TEXT,                  -- status bruto retornado pelo OpenWA
    phone       TEXT,                  -- número E.164 (sem '+'), presente quando conhecido
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata    JSONB                  -- dados extras (push_name, webhook_id, etc.)
);

-- Índice principal: listar eventos do tenant por recência (GET /session/events)
CREATE INDEX IF NOT EXISTS idx_whatsapp_session_events_tenant_occurred
    ON comm.whatsapp_session_events (tenant_id, occurred_at DESC);

-- Índice secundário: filtrar por tipo de evento (relatórios de auditoria)
CREATE INDEX IF NOT EXISTS idx_whatsapp_session_events_event_type
    ON comm.whatsapp_session_events (tenant_id, event_type, occurred_at DESC);

-- RLS obrigatório (make check verifica todas as tabelas multi-tenant)
ALTER TABLE comm.whatsapp_session_events ENABLE ROW LEVEL SECURITY;

-- SELECT: cada tenant vê apenas seus próprios eventos
CREATE POLICY tenant_isolation_select
    ON comm.whatsapp_session_events
    FOR SELECT
    USING (tenant_id = current_setting('request.jwt.claims', true)::jsonb->>'company_id');

-- INSERT/UPDATE/DELETE: escrita isolada por tenant (backend usa service-role)
CREATE POLICY tenant_isolation_modify
    ON comm.whatsapp_session_events
    FOR ALL
    USING (tenant_id = current_setting('request.jwt.claims', true)::jsonb->>'company_id');
