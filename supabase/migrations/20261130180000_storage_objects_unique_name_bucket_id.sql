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
-- This migration creates the index as storage schema admin so that all file
-- upload operations (PUT /object/{bucket}/{path}) succeed without error.

CREATE UNIQUE INDEX IF NOT EXISTS objects_name_bucket_id_key
    ON storage.objects (name, bucket_id);
