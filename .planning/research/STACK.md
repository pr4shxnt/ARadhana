# Stack Research

**Domain:** Existing browser heritage navigation application; PostgreSQL migration and tracking reliability
**Researched:** 2026-12-10
**Confidence:** HIGH for EFC capabilities; MEDIUM for proposed tracking tuning

## Recommended Stack

### Core Technologies

| Technology | Decision | Reason |
|------------|----------|--------|
| EFC 0.12.1 | Retain updated installation | Installed docs confirm native PostgreSQL models, migrations, transactions and relations |
| PostgreSQL | Target persistence engine | Progress, visits, attempts, award events and redemptions have relational integrity requirements |
| EFC `defineTable` | Use for target relational models | `defineModel` works on PostgreSQL but its refs do not become real foreign keys |
| `pg` and `drizzle-orm` | Install during implementation | EFC's documented PostgreSQL drivers; currently absent from application dependencies |
| Redis + BullMQ | Retain existing queue | No demonstrated benefit from coupling queue migration to persistence migration |
| React/Vite/RTK Query | Retain current application | Improve existing user journeys without a frontend rewrite |
| A-Frame/AR.js | Retain for first tracking improvements | Local pipeline, heading fixes and filtering can be delivered before adopting another AR runtime |

### Supporting Libraries

- Use EFC `transaction(async () => ...)` for model operations; model calls automatically join the transaction.
- Use a lightweight local-coordinate filter with measurement quality/freshness gates for GPS. Compare a short adaptive exponential filter with a constant-velocity Kalman filter through trace replay before selecting complexity.
- For heading, preserve circular wrap behavior; evaluate a time-aware adaptive filter such as One Euro. Do not independently smooth Euler axes without considering orientation conventions.
- Use existing Vitest for algorithms and a real PostgreSQL service fixture for integrity/concurrency checks.
- `createTestApp` and an HTTP harness can test real EFC routes; the helper does not initialize database or job infrastructure.

## Installation

Planned backend additions, not executed during initialization:

```bash
cd server
npm install pg drizzle-orm
npm install --save-dev @types/pg
```

Select and record resolved driver/server versions during Phase 2; no unverified latest-version claims are required to initialize planning.

## Alternatives Considered

- Keep MongoDB: technically workable, but leaves this domain's reference/ledger integrity more application-dependent.
- PostgreSQL with portable `defineModel`: useful transitional adapter, insufficient as the final foreign-key design.
- pg-boss: supported by current EFC, optional future simplification; not required for this milestone.
- PostGIS: useful for indexed geographic discovery; not required for one known-target distance calculation. EFC table docs do not expose a native geography field. Any extension/raw-SQL path must be verified separately.
- Native ARCore/ARKit: stronger tracking options, but a different delivery platform and broader scope.

## Version Compatibility

- EFC docs match installed 0.12.1; `server/docs/` is a stale v0.2.11 snapshot.
- Backend Node 22.23.2 is already available; keep separate frontend/backend TypeScript versions unless a concrete incompatibility requires alignment.
- EFC PostgreSQL defaults to UUID IDs; ObjectId data needs explicit transformation, not casting.
- Review pool size across worker count and prepared-statement compatibility with the actual deployment pooler.

## Sources

- [EFC database guide](../../server/node_modules/express-file-cluster/dist/docs/guides/database.md)
- [EFC model API selection](../../server/node_modules/express-file-cluster/dist/docs/guides/which-api.md)
- [EFC table reference](../../server/node_modules/express-file-cluster/dist/docs/api-reference/table.md)
- [EFC testing guide](../../server/node_modules/express-file-cluster/dist/docs/guides/testing.md)
- [AR.js location documentation](https://ar-js-org.github.io/AR.js-Docs/location-based/)
- [One Euro original paper](https://gery.casiez.net/publications/CHI2012-casiez.pdf)
