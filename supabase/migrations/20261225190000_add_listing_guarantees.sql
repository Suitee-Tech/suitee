-- Adiciona garantias locatícias aceitas e observações à projeção sites.listings.
-- Idempotente e preserva RLS já ativa na tabela.
ALTER TABLE sites.listings
    ADD COLUMN IF NOT EXISTS accepted_guarantees JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE sites.listings
    ADD COLUMN IF NOT EXISTS guarantee_notes TEXT;
