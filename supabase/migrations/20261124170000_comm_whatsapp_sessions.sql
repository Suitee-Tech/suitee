-- Migration: comm.whatsapp_sessions
-- Persiste o estado da sessão OpenWA por tenant (mapeamento 1:1 deliberado:
-- sessionID no OpenWA = tenantID do sistema).
--
-- Por que esta tabela existe:
--   Antes desta migration a sessão vivia apenas na memória do container
--   OpenWA. Se o container fosse recriado (deploy, crash) o estado era
--   perdido e o tenant precisava escanear o QR novamente MAIS O status
--   exibido no painel ficava desatualizado entre reinicializações.
--
-- Estratégia de acesso:
--   GetSessionStatus faz fallback ao OpenWA quando o DB indica CONNECTED
--   e updated_at > 30s — evita polling do OpenWA a cada requisição enquanto
--   mantém estado auditável (histórico de conexões, phone, push_name).
--
-- RLS: habilitada. Políticas finas devem ser adicionadas pelo toca-auth
-- (apenas service_role escreve; tenant lê apenas o próprio registro).

CREATE TABLE IF NOT EXISTS comm.whatsapp_sessions (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID        NOT NULL,
    -- session_uuid: UUID interno do OpenWA para esta sessão.
    -- NULL quando a sessão ainda não foi iniciada.
    session_uuid    TEXT,
    -- phone: número E.164 sem '+', ex.: "5511920897534"
    -- NULL enquanto não conectado.
    phone           TEXT,
    -- push_name: nome do perfil WhatsApp do número conectado.
    -- NULL enquanto não conectado.
    push_name       TEXT,
    -- status: espelha o SessionStatus do OpenWA.
    -- Valores: NOT_CONNECTED, STARTING, QR_READY, CONNECTED, DISCONNECTED.
    status          TEXT        NOT NULL DEFAULT 'NOT_CONNECTED',
    -- webhook_id: ID retornado pelo OpenWA ao registrar o webhook inbound.
    -- NULL quando o webhook ainda não foi registrado.
    webhook_id      TEXT,
    -- connected_at: momento em que o status mudou para CONNECTED pela última vez.
    connected_at    TIMESTAMPTZ,
    -- disconnected_at: momento da última desconexão.
    disconnected_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Garante 1 linha por tenant (upsert usa ON CONFLICT em tenant_id).
    CONSTRAINT comm_whatsapp_sessions_tenant_unique UNIQUE (tenant_id)
);

-- Índice primário: lookup por tenant (GetSessionStatus, Upsert, Delete).
CREATE INDEX IF NOT EXISTS idx_comm_whatsapp_sessions_tenant
    ON comm.whatsapp_sessions (tenant_id);

-- Índice secundário: lookup por número (EnsureLeadForPhone, deduplicação).
CREATE INDEX IF NOT EXISTS idx_comm_whatsapp_sessions_phone
    ON comm.whatsapp_sessions (phone)
    WHERE phone IS NOT NULL;

-- Trigger para manter updated_at atualizado automaticamente.
-- Evita ter que lembrar de SET updated_at = now() em cada UPDATE.
CREATE OR REPLACE FUNCTION comm.set_whatsapp_sessions_updated_at()
    RETURNS TRIGGER
    LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_comm_whatsapp_sessions_updated_at
    ON comm.whatsapp_sessions;

CREATE TRIGGER trg_comm_whatsapp_sessions_updated_at
    BEFORE UPDATE ON comm.whatsapp_sessions
    FOR EACH ROW EXECUTE FUNCTION comm.set_whatsapp_sessions_updated_at();

-- RLS: habilitada para que apenas service_role (toca-comm, toca-auth)
-- possa escrever. Acesso de leitura por tenant é gerenciado no nível de
-- aplicação (toca-comm valida tenantID do JWT antes de retornar dados).
ALTER TABLE comm.whatsapp_sessions ENABLE ROW LEVEL SECURITY;

-- Política de leitura: tenant lê apenas o próprio registro.
DROP POLICY IF EXISTS tenant_isolation_select ON comm.whatsapp_sessions;
CREATE POLICY tenant_isolation_select ON comm.whatsapp_sessions FOR SELECT
    USING (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid));

-- Política de escrita: apenas service_role pode escrever (bypassa RLS por definição);
-- a política abaixo cobre operações via JWT autenticado (impede cross-tenant writes).
DROP POLICY IF EXISTS tenant_isolation_modify ON comm.whatsapp_sessions;
CREATE POLICY tenant_isolation_modify ON comm.whatsapp_sessions FOR ALL
    USING (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid))
    WITH CHECK (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid));
