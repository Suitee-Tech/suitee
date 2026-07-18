# Documents roadmap — deferred items (Phase 4)

> **Status documental — revisado em 18/07/2026:** plano de follow-up. I1
> (antivírus de uploads) e I4 (credenciais Clicksign por tenant) continuam
> deliberadamente adiados; o runtime atual ainda usa um provider global por
> variáveis de ambiente. Este arquivo não é o backlog canônico do projeto.

Two items from the Phase 4 roadmap (W3/W4/I2/I3/...) deliberately did
not ship in the round that produced this file. They share a common
property: each requires standing up infrastructure or running a
cross-service migration that's better handled as its own delivery,
not bundled with an in-process refactor.

This document captures the decisions made, the integration shape that
the in-repo code already assumes, and a short checklist for the
follow-up that picks them up.

## I1 — Antivirus scanning of uploads

**Why deferred.** Every option introduces a new runtime dependency:
ClamAV sidecar (~150 MB container, signature updates every few hours),
Cloudflare R2 with bound AV scanning (vendor lock + bucket move), or a
third-party API (cost per scan + latency at upload). The choice is an
infra decision that should be made by the platform owner, not silently
baked into a code change.

**What the code already assumes.**

* `DocumentService.Upload` (see `toca-deal/internal/services/document_service.go`)
  is the single funnel for any byte stream that lands in
  `toca-documents` — webhook subscribers (Clicksign signed PDFs),
  operator-facing handlers, the portal upload route all route through
  it. Plugging an AV step in `Upload` covers every entry point.
* `DocumentService.markPersistFailed` already exists for the
  fail-after-download case — an AV rejection should reuse it with a
  new reason value (`virus`) so the existing failure dashboard and the
  backfill job pick it up automatically.
* The `pkg/metrics` package already exposes per-reason counters
  (`signed_pdf_persist_failed_total{reason}`) — add `virus` to the
  Grafana board legend when the scanner ships.

**Integration shape when this lands.**

```
internal/security/av/scanner.go     // interface Scanner.Scan(ctx, bytes) (Verdict, error)
internal/security/av/clamav.go      // ClamAV TCP client (or sidecar fork)
cmd/server/main.go                  // wires the scanner into DocumentService at boot
```

`DocumentService.Upload` should take the scanner via constructor
injection (optional — nil scanner skips the check, preserving the
no-op default for dev environments and tests). When a verdict comes
back as `infected` or `error`, call `markPersistFailed(ctx, d,
"virus", err)` and return without uploading the bytes.

## I4 — Per-tenant rotation of Clicksign credentials

**Why deferred.** This touches three services (`toca-deal`,
`toca-signature`, the gateway) and requires both a database migration
and an admin UI to be useful. The schema-only step alone (a
`signature.tenant_credentials` table + the loader change in
`toca-signature`) needs ops sign-off on the secret storage backend.

**What the code already assumes.**

* `toca-signature` reads Clicksign credentials from environment
  variables at boot. Any per-tenant resolver replaces the env loader
  with a function that takes a tenant id and returns the credential
  bundle.
* The existing `ContractSignedURLLookup` interface in `toca-deal`
  doesn't carry credentials — it's wired by the signed-URL helper,
  which is what we want: the deal layer stays oblivious to credentials.

**Integration shape when this lands.**

```
toca-signature/internal/credentials/store.go     // Store.Resolve(tenantID) (Credentials, error)
toca-signature/internal/credentials/postgres.go  // backed by signature.tenant_credentials table
toca-signature/internal/clicksign/client.go      // per-call credential lookup instead of cached singleton
```

Rotation endpoint lives on the admin API in `toca-signature` and
writes via the store. The database table should keep a `version`
column so an old credential can be deprecated without immediate
deletion (in-flight envelopes might still reference it).

## Operational hooks already in place

Even with I1 and I4 deferred, the following Phase-1-to-3 work makes
both delivery paths easier:

* **Audit trail** (`pkg/audit`) — both AV rejections and credential
  rotations should record an audit row so the security team has a
  single grep target.
* **`PersistenceStatus` field on Document** (Phase 3/S1) — AV
  rejections naturally land in `failed` state with the reason in
  `LastPersistError`; the backfill endpoint reads from the same
  field.
* **Per-reason failure metric** — adding `virus` to the existing
  `reason` label requires no Prometheus schema change.

## When picking these up

1. Read this file first — make sure the assumptions still hold.
2. Update the canonical [technical TODO](../TODO.md) and this file to remove
   the item from "deferred".
3. Add a paragraph to `docs/domain/documents-status-mapping.md` if
   the new code introduces a new persistence or business state.
