import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'

/**
 * `Listings.acceptedGuarantees` foi alterado para `type: 'select', hasMany: true`.
 * No @payloadcms/drizzle (Postgres), campos `select` com `hasMany` são persistidos
 * em uma tabela própria (`payload.listings_accepted_guarantees`) com o enum
 * `payload.enum_listings_accepted_guarantees`.
 *
 * Esta migration é totalmente idempotente e aditiva (não altera `listings_texts`).
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'payload'
          AND t.typname = 'enum_listings_accepted_guarantees'
      ) THEN
        CREATE TYPE "payload"."enum_listings_accepted_guarantees" AS ENUM (
          'GARANTIA_DIGITAL',
          'SEGURO_FIANCA',
          'TITULO_CAPITALIZACAO',
          'CAUCAO',
          'FIADOR',
          'CARTA_FIANCA_BANCARIA',
          'CESSAO_FIDUCIARIA',
          'SEM_GARANTIA'
        );
      END IF;
    END
    $$;

    CREATE TABLE IF NOT EXISTS "payload"."listings_accepted_guarantees" (
      "order" integer NOT NULL,
      "parent_id" integer NOT NULL,
      "value" "payload"."enum_listings_accepted_guarantees",
      "id" serial PRIMARY KEY NOT NULL
    );

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'payload'
          AND c.conname = 'listings_accepted_guarantees_parent_fk'
      ) THEN
        ALTER TABLE "payload"."listings_accepted_guarantees"
          ADD CONSTRAINT "listings_accepted_guarantees_parent_fk"
          FOREIGN KEY ("parent_id")
          REFERENCES "payload"."listings"("id")
          ON DELETE cascade
          ON UPDATE no action;
      END IF;
    END
    $$;

    CREATE INDEX IF NOT EXISTS "listings_accepted_guarantees_order_idx"
      ON "payload"."listings_accepted_guarantees" USING btree ("order");

    CREATE INDEX IF NOT EXISTS "listings_accepted_guarantees_parent_idx"
      ON "payload"."listings_accepted_guarantees" USING btree ("parent_id");

    DO $$
    DECLARE r TEXT;
    BEGIN
      FOREACH r IN ARRAY ARRAY['toca_app', 'toca_service', 'suitee_app', 'suitee_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
          EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "payload"."listings_accepted_guarantees" TO %I', r);
          EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE "payload"."listings_accepted_guarantees_id_seq" TO %I', r);
        END IF;
      END LOOP;
    END
    $$;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE IF EXISTS "payload"."listings_accepted_guarantees" CASCADE;
    DROP TYPE IF EXISTS "payload"."enum_listings_accepted_guarantees";
  `)
}
