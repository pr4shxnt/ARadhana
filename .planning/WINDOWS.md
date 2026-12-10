---
schema_version: 1
open_count: 1
waived_count: 0
fixed_count: 0
total_count: 1
last_updated: 2026-12-10T12:09:17.106Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 01 | deviation | server/tests/baseline.test.ts |  | Existing-behavior characterization tests passed on first valid run; no artificial RED evidence or production mutation introduced. | open |  | 2026-12-10T12:09:17.106Z |  |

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
  }
]
````
