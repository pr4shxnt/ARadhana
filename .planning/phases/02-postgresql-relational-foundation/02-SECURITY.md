---
phase: "02"
slug: postgresql-relational-foundation
status: verified
threats_open: 0
asvs_level: 1
register_authored_at_plan_time: true
created: "2026-12-11"
---

# Phase 2 — Security

ASVS L1 audit of all six authored plan registers. Standard source review found five preservation gaps; all were repaired with targeted regressions and five atomic commits documented in 02-REVIEW-FIX.md. Full affected suite passed 44/44 after repair. Shared T-02-SC appears in all plans and is audited once below.

## Trust Boundaries

| Boundary | Description |
|---|---|
| Local configuration → owned test PostgreSQL | Literal loopback, checked test namespace, schema marker/owner before mutation |
| Source → private snapshot → converter | Read-only/immutable extraction, hashes, private full data and redacted report |
| Converter → target → acceptance | Blocking anomaly policy, transaction-bound maps, independent reconciliation and recovery |

## Threat Register

| Threat ID | Component | Severity | Disposition | Evidence | Status |
|---|---|---|---|---|---|
| T-02-01 | Target/cleanup | high | mitigate | server/postgres/tests/helpers/target.ts: fixture marker, role/database ownership and guarded cleanup; tracer.test.ts | closed |
| T-02-02 | CLI/model discovery | high | mitigate | server/postgres/scripts/efc.mjs and tests/helpers/schema.ts: isolated cwd, sanitized child environment, registry tests | closed |
| T-02-03 | Pool/process lifecycle | medium | mitigate | server/postgres/efc.config.ts: max 2, idle 5s, connect 3s, prepared 20; efc.mjs: 15s deadline; tracer.test.ts | closed |
| T-02-04 | Account/session ownership | high | mitigate | model/Identity.ts and identity_content migration: separate users/admins, session XOR and FKs; integrity.test.ts | closed |
| T-02-05 | Schema/coordinates | high | mitigate | versioned migrations plus src/lib/catalog.ts; integrity.test.ts rejects raw invalid writes | closed |
| T-02-06 | Permanent award identity | high | mitigate | journeys_rewards migration typed targets and unique indexes; ledger.test.ts | closed |
| T-02-07 | Migration replay | high | mitigate | migrations.test.ts: independent targets, replay/rollback/failure retry, catalog and drift | closed |
| T-02-08 | Seeds | high | mitigate | src/lib/seedContent.ts: immutable seed keys, transaction/advisory lock; seeds.test.ts | closed |
| T-02-09 | Admin seed | high | mitigate | src/seeds/admin.ts: configured create-only password, repeat preserves credentials; seeds.test.ts secret-output checks | closed |
| T-02-10 | Source extraction | high | mitigate | src/import/source.ts: no source write probe; unsupported requested principal verification refuses before connection; consistency declaration and before/after digests; import-inventory.test.ts | closed |
| T-02-11 | Snapshot/report privacy | high | mitigate | source.ts: 0600 private snapshots; inventory.ts/report.ts redact secrets; import-inventory.test.ts | closed |
| T-02-12 | Conversion identity | high | mitigate | convert.ts: entity-qualified references, strict coordinates and blocking anomalies; import-convert.test.ts | closed |
| T-02-13 | Mapping/apply | high | mitigate | apply.ts: EFC transactions bind target rows and LegacyMap; source hashes/unique identities; import.test.ts | closed |
| T-02-14 | Retry/recovery | high | mitigate | apply.ts: manifest ownership/advisory lock/lease; import-recovery.test.ts proves injected rollback/resume | closed |
| T-02-15 | Reconciliation | high | mitigate | reconcile.ts and import.test.ts: independent counts, ordering, financial/history/visitor/source checks | closed |
| T-02-16 | Actual-source rehearsal | high | mitigate | User explicitly confirmed no data to migrate; docs/postgresql-rehearsal-report.md scopes actual-source rehearsal not applicable. Synthetic before/after hashes tested; retained-data selection would reopen this boundary | closed |
| T-02-17 | Acceptance/report integrity | high | mitigate | acceptance.test.ts requires sourceKind synthetic and actualSourceAcceptance false; report explicitly records scope and UAT approval | closed |
| T-02-18 | Private source evidence | high | mitigate | No retained data read; private snapshot mode/redaction tests and protected local environment | closed |
| T-02-SC | Dependencies | high | mitigate | server/package-lock.json pins pg 8.23.1 and drizzle-orm 0.45.4 with integrity; existing EFC/native mongodb reused; no package added by this closure | closed |

All implementation paths are relative to server/postgres unless stated otherwise. T-02-16 is closed for the user-selected fresh-start scope, not by asserting an unperformed actual-source rehearsal.

## Accepted Risks Log

No accepted risks. No risk was auto-accepted to close this register.

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|---|---|---|---|---|
| 2026-12-11 | 19 unique | 19 | 0 | GSD secure-phase L1 audit |

## Sign-Off

- [x] Every authored threat has a disposition and evidence.
- [x] No blocking threats remain for this Phase 2 scope.
- [x] Actual-source scope and synthetic evidence remain distinct.
- [x] status: verified; threats_open: 0.

Approval: mitigation-presence verification 2026-12-11. This is not a production penetration test.


## Remediation Audit

CR-01 b3e766c: source permission checks cannot write and unsupported verification fails closed. CR-05 a977f12: exclusive output creation rejects existing paths, source aliases and duplicate outputs. CR-02 6af6a18: transaction-bound account timestamp preservation and complete verbatim source archives. CR-03 d8791e2: actual persisted entity/reference/history/archive projection compared, with eleven sum/count-preserving mutations rejected. CR-04 d8308a3: cleanup requires immutable plan, write locks and complete reconciliation; later activity causes rollback/refusal. All five regressions first reproduced the defect then passed. Independent canonical verifier follows this audit; no accepted risks.

