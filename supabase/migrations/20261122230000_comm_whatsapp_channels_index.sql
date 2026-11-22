-- Migration: idx_comm_channels_whatsapp_phone
-- Criado em: 2026-11-22
-- Propósito: Suporte eficiente ao lookup de canal WhatsApp por telefone
--            externo no webhook inbound do OpenWA (GetChannelByExternalPhone).
--
-- Contexto:
--   O canal ChannelTypeWhatsApp guarda os campos de provider externo
--   (external_provider, external_session_id, external_phone) no JSONB
--   metadata — sem coluna DDL separada (padrão do projeto comm.channels).
--
--   A cada mensagem inbound do OpenWA, o handler busca:
--     SELECT metadata FROM comm.channels
--     WHERE tenant_id = $1
--       AND (metadata->>'type') = 'whatsapp'
--       AND (metadata->>'external_phone') = $2
--       AND deleted_at IS NULL
--
--   Sem índice isso seria seq scan em todos os canais do tenant. Com o
--   índice de expressão JSONB abaixo, a busca é O(log n).
--
-- Backfill: não necessário — canais existentes são direct/group/support/
--           lead/deal e nunca têm external_phone no metadata.

-- Index de expressão JSONB para lookup por phone no canal WhatsApp.
-- Partial index (WHERE type=whatsapp) para não impactar outros tipos.
CREATE INDEX IF NOT EXISTS idx_comm_channels_whatsapp_phone
  ON comm.channels (tenant_id, ((metadata->>'external_phone')))
  WHERE (metadata->>'type') = 'whatsapp'
    AND deleted_at IS NULL;

-- Index auxiliar por session (= tenantID no OpenWA) — útil para
-- listar todos os canais WhatsApp de um tenant (painel de gestão).
CREATE INDEX IF NOT EXISTS idx_comm_channels_whatsapp_session
  ON comm.channels (tenant_id, ((metadata->>'external_session_id')))
  WHERE (metadata->>'type') = 'whatsapp'
    AND deleted_at IS NULL;
