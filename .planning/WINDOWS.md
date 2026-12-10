---
schema_version: 1
open_count: 2
waived_count: 0
fixed_count: 0
total_count: 2
last_updated: 2026-12-10T12:16:44.504Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 01 | deviation | server/tests/baseline.test.ts |  | Existing-behavior characterization tests passed on first valid run; no artificial RED evidence or production mutation introduced. | open |  | 2026-12-10T12:09:17.106Z |  |
| 2 | 01 | deviation | client/tests/baseline.spec.ts |  | Plan 01-02 characterizes existing auth behavior with passing browser tests; no asserted RED-to-GREEN sequence is claimed. | open |  | 2026-12-10T12:16:44.504Z |  |

````json
[
  {
    "id": 1,
    "kind": "deviation",
    "phase": "01",
    "file": "server/tests/baseline.test.ts",
    "line": null,
    "description": "Existing-behavior characterization tests passed on first valid run; no artificial RED evidence or production mutation introduced.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-10T12:09:17.106Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 2,
    "kind": "deviation",
    "phase": "01",
    "file": "client/tests/baseline.spec.ts",
    "line": null,
    "description": "Plan 01-02 characterizes existing auth behavior with passing browser tests; no asserted RED-to-GREEN sequence is claimed.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-10T12:16:44.504Z",
    "resolved_at": null,
    "milestone": null
  }
]
````
