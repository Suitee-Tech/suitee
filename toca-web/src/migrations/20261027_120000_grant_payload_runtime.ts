import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'

/**
 * O schema `payload` é criado pela role de migration (postgres), mas o Next
 * conecta com `toca_app`. Sem estes grants, a vitrine sobe mas o Payload não
 * consegue ler nem escrever nas próprias tabelas.
 *
 * Mantemos a migration idempotente: em bancos onde as roles ainda não existem
 * (testes/ambientes locais) o bloco apenas não faz nada.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DO $$
    DECLARE r TEXT;
    BEGIN
      FOREACH r IN ARRAY ARRAY['toca_app', 'toca_service', 'suitee_app', 'suitee_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
          EXECUTE format('GRANT USAGE ON SCHEMA payload TO %I', r);
          EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA payload TO %I', r);
          EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA payload TO %I', r);
          EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA payload GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', r);
          EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA payload GRANT USAGE, SELECT ON SEQUENCES TO %I', r);
        END IF;
      END LOOP;
    END
    $$;
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  // Grants são idempotentes e não devem ser removidos num rollback de schema.
}
