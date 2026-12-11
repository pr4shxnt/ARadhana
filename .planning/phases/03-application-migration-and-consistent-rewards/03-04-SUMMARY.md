---
phase: 03-application-migration-and-consistent-rewards
plan: "04"
subsystem: transactional-quiz-redeem
tags: [postgresql, transactions, concurrency, idempotency, quiz, redemption, vitest]
status: complete
requires:
  - phase: 03-application-migration-and-consistent-rewards
    provides: Relational rewards module and atomic visit confirmation from Plan 03-03
provides:
  - Atomic PostgreSQL quiz authoring (deferred FK + 409 overwrite guard over existing attempts), snapshot-based review read, and concurrent-safe quiz submission (`server/src/lib/quiz.ts`)
  - Conditional-balance idempotent reward redemption (`POST /user/points/redeem`) with `Idempotency-Key` / `request_key` replay protection and client header wiring (`client/src/store/api/arApi.ts`)
  - Real PostgreSQL concurrency (10x parallel submits, 10x distinct-key overspend race, 10x identical-key retries) and injected mid-operation rollback proofs
affects: [03-05, 03-06]
tech-stack:
  added: []
  patterns: [QuizAttempt-first unique insert with immutable snapshot, FOR UPDATE wallet + conditional total >= cost debit, Idempotency-Key replay with 409 catalog-mismatch rejection]
key-files:
  created: [server/src/lib/quiz.ts, server/tests/pg-txn-quiz-redeem.test.ts]
  modified: [server/src/api/visiting-places/[id]/quiz/index.ts, server/src/api/visiting-places/[id]/quiz/attempt.ts, server/src/api/user/points/redeem.ts, client/src/store/api/arApi.ts]
key-decisions:
  - "Kept client redeemReward mutation backward-compatible with string rewardId arguments while automatically generating a UUID Idempotency-Key header and request_key payload field (also accepting explicit { rewardId, requestKey } for retries)."
  - "On insufficient balance during redemption, deleted/rolled back the provisional redemption row so failed insufficient-funds attempts never burn a client idempotency key."
requirements-completed: [TXN-02, TXN-03, TXN-04]
duration: 6min
completed: 2026-12-11
---

# Phase 3 Plan 4: Atomic Quiz Submissions & Idempotent Redemptions Summary

**Verified `TXN-02`, `TXN-03`, and `TXN-04` against real PostgreSQL under 10x concurrent quiz submissions, 10x concurrent distinct-key overspend races, 10x identical-key retries, conflicting-key catalog checks, and injected mid-transaction rollbacks (`3/3` passing in 5.00s).**

## Accomplishments

- Built `server/src/lib/quiz.ts` and migrated `GET/PUT /visiting-places/:id/quiz` and `POST /visiting-places/:id/quiz/attempt`:
  - `PUT` saves quiz + 5 questions + options inside one `withPgTransaction` (deferred `question_correct_option` FK validates at commit) and rejects overwriting a quiz with existing attempts (`409`).
  - `GET` locks until place completion (unless admin), strips `correct_index`, and serves review from immutable `quizattempts.snapshot`.
  - `POST` validates exact 5 in-bounds integer answers (`400`), inserts `quizattempts` first (`ON CONFLICT DO NOTHING` → `409` on duplicates), inserts `rewardevents(kind='quiz')`, and atomically increments `wallets.total` in one transaction.
- Migrated `POST /user/points/redeem` and updated `client/src/store/api/arApi.ts` with `Idempotency-Key`:
  - Conditional `UPDATE wallets SET total = total - cost WHERE total >= cost` prevents overspending under 10x parallel distinct-key races (1× `200`, 9× `400`, balance = `0`).
  - Unique `(user, request_key)` deduplicates 10x parallel identical-key retries (1 debit, 9 `replayed: true`) and rejects catalog mismatch on reused keys (`409`).
- Verified injected mid-operation rollbacks (`after_attempt`, `after_event`, `after_redemption`, `after_debit`) and global `reconcileAllWallets()` (`ok: true`, 0 mismatches).

## Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` & `npm --prefix server run build` — passed.
- `npm --prefix server run test:pg -- --testNamePattern "txn quiz|txn redeem"` — **3/3 passed** (5.00s).
- `npm --prefix client run lint -- --max-warnings 0` & `npm --prefix client run build` — passed.
