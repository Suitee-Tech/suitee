\set ON_ERROR_STOP on
\set QUIET on

SELECT set_config('suitee.expected_session_role', :'expected_session_role', false);
SELECT set_config('suitee.expected_migration_role', :'expected_migration_role', false);
SELECT set_config('suitee.database_check_mode', :'check_mode', false);
SELECT set_config('suitee.require_checksum_ledger', :'require_checksum_ledger', false);

DO $suitee_database_security_check$
DECLARE
    expected_session_role TEXT := current_setting('suitee.expected_session_role');
    expected_migration_role TEXT := current_setting('suitee.expected_migration_role');
    check_mode TEXT := current_setting('suitee.database_check_mode');
    require_checksum_ledger BOOLEAN := current_setting('suitee.require_checksum_ledger')::BOOLEAN;
    ledger_oid OID := to_regclass('ops.deployment_migration_checksums');
    ledger_owner TEXT;
    guard_function_oid OID := to_regprocedure('ops.reject_deployment_migration_checksum_mutation()');
    invariant_count INTEGER;
    privilege_name TEXT;
BEGIN
    IF session_user <> expected_session_role OR current_user <> expected_session_role THEN
        RAISE EXCEPTION
            'database session identity mismatch: expected %, session_user %, current_user %',
            expected_session_role, session_user, current_user;
    END IF;

    IF check_mode NOT IN ('migration', 'service') THEN
        RAISE EXCEPTION 'invalid database security check mode: %', check_mode;
    END IF;

    IF check_mode = 'service'
       AND pg_has_role(session_user, expected_migration_role, 'MEMBER') THEN
        RAISE EXCEPTION 'runtime role is a member of migration role %', expected_migration_role;
    END IF;

    IF ledger_oid IS NULL THEN
        IF require_checksum_ledger THEN
            RAISE EXCEPTION 'checksum ledger is required but absent';
        END IF;
        RETURN;
    END IF;

    SELECT pg_get_userbyid(c.relowner)
      INTO ledger_owner
      FROM pg_class AS c
     WHERE c.oid = ledger_oid
       AND c.relkind = 'r'
       AND c.relrowsecurity;
    IF ledger_owner IS DISTINCT FROM expected_migration_role THEN
        RAISE EXCEPTION
            'checksum ledger owner/RLS mismatch: expected owner %, observed %',
            expected_migration_role, COALESCE(ledger_owner, '<invalid>');
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_constraint
     WHERE conrelid = ledger_oid
       AND contype = 'p';
    IF invariant_count <> 1 THEN
        RAISE EXCEPTION 'checksum ledger must have exactly one primary key';
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_constraint
     WHERE conrelid = ledger_oid
       AND contype = 'c';
    IF invariant_count <> 5 THEN
        RAISE EXCEPTION 'checksum ledger check-constraint count mismatch: %', invariant_count;
    END IF;

    IF guard_function_oid IS NULL THEN
        RAISE EXCEPTION 'checksum append-only trigger function is absent';
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_proc AS p
      JOIN pg_namespace AS n ON n.oid = p.pronamespace
      JOIN pg_language AS l ON l.oid = p.prolang
     WHERE p.oid = guard_function_oid
       AND n.nspname = 'ops'
       AND p.proname = 'reject_deployment_migration_checksum_mutation'
       AND p.prorettype = 'trigger'::regtype
       AND NOT p.prosecdef
       AND pg_get_userbyid(p.proowner) = expected_migration_role
       AND l.lanname = 'plpgsql'
       AND array_position(p.proconfig, 'search_path=""') IS NOT NULL
       AND btrim(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')) =
           'BEGIN RAISE EXCEPTION ''ops.deployment_migration_checksums is append-only''; RETURN NULL; END;';
    IF invariant_count <> 1 THEN
        RAISE EXCEPTION 'checksum append-only trigger function definition drifted';
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_trigger
     WHERE tgrelid = ledger_oid
       AND NOT tgisinternal
       AND tgname = 'deployment_migration_checksums_append_only'
       AND tgenabled = 'O'
       AND tgtype = 58
       AND tgfoid = guard_function_oid;
    IF invariant_count <> 1 OR
       (SELECT count(*) FROM pg_trigger WHERE tgrelid = ledger_oid AND NOT tgisinternal) <> 1 THEN
        RAISE EXCEPTION 'checksum append-only trigger definition drifted';
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_class AS c
      CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
      LEFT JOIN pg_roles AS grantee ON grantee.oid = acl.grantee
     WHERE c.oid = ledger_oid
       AND (acl.grantee = 0 OR grantee.rolname IN ('anon', 'authenticated', 'service_role'));
    IF invariant_count <> 0 THEN
        RAISE EXCEPTION 'checksum ledger has forbidden runtime/public ACL entries';
    END IF;

    SELECT count(*)
      INTO invariant_count
      FROM pg_proc AS p
      CROSS JOIN LATERAL aclexplode(p.proacl) AS acl
      LEFT JOIN pg_roles AS grantee ON grantee.oid = acl.grantee
     WHERE p.oid = guard_function_oid
       AND (acl.grantee = 0 OR grantee.rolname IN ('anon', 'authenticated', 'service_role'));
    IF invariant_count <> 0 THEN
        RAISE EXCEPTION 'checksum guard function has forbidden runtime/public ACL entries';
    END IF;

    IF check_mode = 'service' THEN
        IF session_user = ledger_owner OR pg_has_role(session_user, ledger_owner, 'MEMBER') THEN
            RAISE EXCEPTION 'runtime role can assume ownership of checksum ledger';
        END IF;
        FOREACH privilege_name IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
            IF has_table_privilege(session_user, ledger_oid, privilege_name) THEN
                RAISE EXCEPTION 'runtime role has forbidden % privilege on checksum ledger', privilege_name;
            END IF;
        END LOOP;
    END IF;
END;
$suitee_database_security_check$;
