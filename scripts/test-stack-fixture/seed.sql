-- Only consumed by scripts/test-stack.sh, in its disposable Compose project.
DO $$ BEGIN
  IF current_database() <> 'toca_test' THEN
    RAISE EXCEPTION 'refusing to seed a non-test database';
  END IF;
END $$;

INSERT INTO crm.leads (id, tenant_id, metadata)
VALUES ('11111111-1111-4111-8111-111111111103', '11111111-1111-4111-8111-111111111101',
  '{"ID":"11111111-1111-4111-8111-111111111103",
    "TenantID":"11111111-1111-4111-8111-111111111101",
    "AccountID":"11111111-1111-4111-8111-111111111102",
    "Name":"Cliente de teste", "Email":"client@example.invalid", "Phone":"11900000000",
    "Source":"MANUAL", "Status":"QUALIFIED", "IsClient":true,
    "AssignedBrokerID":"11111111-1111-4111-8111-111111111105",
    "recommended_property_id":"11111111-1111-4111-8111-111111111104",
    "recommended_property_snapshot":{"id":"11111111-1111-4111-8111-111111111104", "title":"Imóvel de teste"}}'::jsonb);
