import * as migration_20261026_155217_initial from './20261026_155217_initial';
import * as migration_20261026_181053_add_tenant_creci from './20261026_181053_add_tenant_creci';
import * as migration_20261027_120000_grant_payload_runtime from './20261027_120000_grant_payload_runtime';
import * as migration_20261225_190000_add_listing_guarantees from './20261225_190000_add_listing_guarantees';
import * as migration_20261226_020000_add_listings_accepted_guarantees from './20261226_020000_add_listings_accepted_guarantees';

export const migrations = [
  {
    up: migration_20261026_155217_initial.up,
    down: migration_20261026_155217_initial.down,
    name: '20261026_155217_initial',
  },
  {
    up: migration_20261026_181053_add_tenant_creci.up,
    down: migration_20261026_181053_add_tenant_creci.down,
    name: '20261026_181053_add_tenant_creci'
  },
  {
    up: migration_20261027_120000_grant_payload_runtime.up,
    down: migration_20261027_120000_grant_payload_runtime.down,
    name: '20261027_120000_grant_payload_runtime'
  },
  {
    up: migration_20261225_190000_add_listing_guarantees.up,
    down: migration_20261225_190000_add_listing_guarantees.down,
    name: '20261225_190000_add_listing_guarantees',
  },
  {
    up: migration_20261226_020000_add_listings_accepted_guarantees.up,
    down: migration_20261226_020000_add_listings_accepted_guarantees.down,
    name: '20261226_020000_add_listings_accepted_guarantees',
  },
];
