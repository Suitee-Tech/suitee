-- Fotos e laudos de vistorias sao gravados pelo servico toca-ops usando a
-- service role no bucket privado toca-inspections. O acesso do navegador ocorre
-- somente por URL assinada de curta duracao emitida pelo backend.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public)
  VALUES ('toca-inspections', 'toca-inspections', false)
  ON CONFLICT (id) DO UPDATE
  SET public = false;
END $$;
