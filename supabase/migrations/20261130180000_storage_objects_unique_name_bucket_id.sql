-- Migration: add missing UNIQUE index on storage.objects (name, bucket_id)
--
-- Supabase Storage >= v1.54 uses versioning columns (is_versioned, archived_at)
-- and replaces the classic UNIQUE constraint with partial/conditional indexes.
-- However, the storage-api still issues:
--   ON CONFLICT ("name", "bucket_id") DO UPDATE ...
-- which requires a simple (unconditional) UNIQUE index on those two columns
-- for PostgreSQL to satisfy the arbiter resolution (plancat.c infer_arbiter_indexes).
-- Without this index PostgreSQL raises error code 42P10 (invalid_column_reference).
--
-- In local/CI environments where storage.objects does not exist (e.g. --exclude
-- storage-api), already has an unconditional unique index on (name, bucket_id) /
-- (bucket_id, name) (such as bucketid_objname in storage-api v1.54.0), or is
-- owned by supabase_storage_admin without privilege for the migration role,
-- skip gracefully so clean bootstrap (`supabase start` / `supabase db reset`)
-- never aborts with SQLSTATE 42501.

DO $$
DECLARE
  storage_objects_oid REGCLASS;
  has_unconditional_unique BOOLEAN := FALSE;
BEGIN
  BEGIN
    storage_objects_oid := to_regclass('storage.objects');
    IF storage_objects_oid IS NULL THEN
      RETURN;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM pg_index i
      WHERE i.indrelid = storage_objects_oid
        AND i.indisunique
        AND i.indisvalid
        AND i.indpred IS NULL
        AND i.indexprs IS NULL
        AND i.indnatts = 2
        AND i.indnkeyatts = 2
        AND (
          SELECT array_agg(a.attname::text ORDER BY a.attname::text)
          FROM unnest(i.indkey::int2[]) AS k(attnum)
          JOIN pg_attribute a
            ON a.attrelid = storage_objects_oid
           AND a.attnum = k.attnum
        ) = ARRAY['bucket_id', 'name']
    ) INTO has_unconditional_unique;

    IF has_unconditional_unique THEN
      RETURN;
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS objects_name_bucket_id_key
      ON storage.objects (name, bucket_id);
  EXCEPTION
    WHEN insufficient_privilege THEN
      RAISE NOTICE 'Skipping objects_name_bucket_id_key on storage.objects: role "%" lacks privilege', current_user;
  END;
END $$;
