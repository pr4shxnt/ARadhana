# Phase 2 source and boundary coverage

No external API integration: this phase adds local EFC/PostgreSQL schema, provisioning and Mongo-to-PostgreSQL rehearsal tooling; no third-party product API capability is being partially integrated.

| Source | Item | Plan/tasks | Status |
|---|---|---|---|
| GOAL | Reproducible relational schema, migrations, safe seeds and verified source conversion rehearsal | 02-01 through 02-06 | COVERED |
| REQ | DB-01 real explicit PostgreSQL environment and bounded runtime | 02-01-01/02/03, 02-06-01 | COVERED |
| REQ | DB-02 inferred defineTable domain and explicit ownership | 02-02-01/02/03 | COVERED |
| REQ | DB-03 actual SQL FK/required/check/unique rejection | 02-02-02/03, 02-03-01 | COVERED |
| REQ | DB-04 bounded numeric coordinates and place-unique integer order | 02-02-02, 02-04-02 | COVERED |
| REQ | DB-05 replay, tighten, verify, drift and validated catalogs | 02-01-03, 02-03-01 | COVERED |
| REQ | DB-06 repeated/concurrent sample/admin seed preservation | 02-03-02/03 | COVERED |
| REQ | DB-07 inventory, all references, reconciliation and recovery | 02-04/05; actual retained-source gate 02-06-02/03 | COVERED; actual execution pending |
| RESEARCH | Global registry/cwd discovery and CLI pool limitation | 02-01 | COVERED |
| RESEARCH | Separate account proposal, Session ambiguity, UUID/token handoff | 02-02-01; 02-04-02 | COVERED; policy checkpoint |
| RESEARCH | Direct SQL/catalog enforcement beyond EFC validators/drift | 02-02/03 | COVERED |
| RESEARCH | Destructive legacy seed flows must not be reused | 02-03 | COVERED |
| RESEARCH | Every legacy collection/field, polymorphic refs, name-only milestones, snapshots, unknown data | 02-04/05 | COVERED |
| RESEARCH | Source preservation, anomaly stops, durable map, recovery, synthetic/actual distinction | 02-04/05/06 | COVERED |
| RESEARCH | Package pins/provenance, secret-safe evidence and owned cleanup | All threat models; 02-01 install | COVERED |
| CONTEXT | No phase CONTEXT; user selected existing requirements and research | All plans follow approved AGENTS/project constraints | COVERED |
| EDGE | DB-01 interruption/competing fixture owners | 02-01-02 | COVERED |
| EDGE | DB-04 equality/null/empty/bounds/fractional/duplicate order | 02-02-02; 02-04-02 | COVERED |
| EDGE | DB-04 repeat/concurrent/interrupted import | 02-05-02 | COVERED |
| EDGE | DB-06 repeat/concurrent seeds preserve activity/credentials | 02-03-02/03 | COVERED |

Unclassified probes for DB-02/03/05/07 add no invented behavior; their concrete requirement boundaries are covered above. No source artifact items were silently deferred. Explicit exclusions: application cutover/DTO/token enforcement, race-safe business services, bounded reports, tracking and real-phone evaluation belong to subsequent phases. Unknown actual-source quality/access is an execution checkpoint, not waived DB-07 evidence.

Prohibitions carried into plan invariants/tasks: no source deletion or implicit disposable dataset; no silent data repair/balance adjustment; no generic string reference replacing real relationships; no URL-only cutover; no default `.env` source/target selection; no non-owned cleanup; no false claim that synthetic replay proves phone/camera/GPS accuracy. Every plan has unique T-02-NN threats; T-02-SC is the intentionally shared supply-chain row.
