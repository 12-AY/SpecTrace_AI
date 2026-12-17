# Threat list: threats, controls and verifying evidence

**Rule:** M4 asks for relevant threats, implemented controls, and evidence that verifies the controls.
Built from the code at commit `bcd6b9a` (2026-12-17). The test paths are real files in the repository.

**Honesty note:** the "Verifying test" column names the suites that check each control. They were last run against PostgreSQL on 2026-12-08 (P1 evidence: 36 suites, 1168 tests passing). They were **not** re-run for this file because no database is available on this machine. Re-run them and save the output as `security-suites.txt` (command at the end) to close that.

| # | Threat | Asset | Control in code | Verifying test | Gap |
|---|---|---|---|---|---|
| T1 | Privilege escalation by role | project data | `apps/api/src/authz/guards/project-access.guard.ts`, `packages/shared/src/permissions.ts` | `apps/api/test/permissions/matrix.e2e.spec.ts`, `test/authz/access.e2e.spec.ts`, `test/authz/route-markers.spec.ts` | none |
| T2 | IDOR across projects (guessing ids) | requirements, test cases | `apps/api/src/authz/resource-resolver.ts`; composite foreign keys | `test/permissions/idor.e2e.spec.ts`, `test/db/integrity.spec.ts` | none |
| T3 | CSRF | state-changing routes | `apps/api/src/authz/guards/csrf.guard.ts` (`X-Requested-With`); SameSite=Lax (`auth/auth.controller.ts`) | `test/auth/guards.e2e.spec.ts` | none |
| T4 | Credential brute force | accounts | `apps/api/src/auth/auth-rate-limit.guard.ts` (10 per minute per IP, 429) | `test/auth/rate-limit.e2e.spec.ts` | Per IP, in memory: reset on restart, not shared between instances, no per-account lockout |
| T5 | Password database leak | passwords | argon2id in `auth/password.service.ts` | `test/auth/session-password.spec.ts` | none |
| T6 | Session forgery or theft | session | signed token with 8 h absolute expiry (`auth/session.service.ts`); httpOnly; Secure in production | `test/auth/session-password.spec.ts`, `test/core/cors-cookie.e2e.spec.ts` | Logout only clears the cookie (the token is stateless), so a stolen token stays valid until it expires |
| T7 | Stored XSS from user or model text | other users' browsers | React escaping; `dangerouslySetInnerHTML` appears 0 times in `apps/web/src` (searched 2026-12-17) | `apps/web/src/test/ai.test.tsx` | No CSP or other security headers (0 matches for nosniff, X-Frame, frame-ancestors, helmet in `apps/api/src`) |
| T8 | Information disclosure through errors | internals | `core/errors/all-exceptions.filter.ts`, `to-error-response.ts`, `prisma-errors.ts` (generic 500) | `test/core/filter.e2e.spec.ts`, `test/core/errors.spec.ts`, `test/core/db-errors.spec.ts` | none |
| T9 | Cross-origin reads | API data | explicit CORS allow-list (`app.setup.ts`) | `test/core/cors-cookie.e2e.spec.ts` | none |
| T10 | Secrets or injected text in logs | logs | `core/logging/redact.ts`, `request-id.middleware.ts` | `test/core/logging.spec.ts` | none |
| T11 | Secret committed to git | LLM key, session secret | `.gitignore` (`.env`, `.env.*`); config validation in `core/config/env.ts` | `test/core/config.spec.ts`; `evidence/security/secret-scan.txt` (0 matches across 55 commits, all branches) | No secret scan in CI (SRS NFR-SEC-002 asks for one); regex scan only |
| T12 | Malformed or mass-assigned input | data integrity | Zod schemas in `packages/shared/src/schemas`; `core/validation/zod-validation.pipe.ts`, `uuid-param.pipe.ts` | `test/core/filter.e2e.spec.ts`; shared tests (84, re-run 2026-12-17); `apps/web/e2e/j2.spec.ts` | none |
| T13 | Prompt injection or unsafe model output | test-case quality | `ai/output-schemas.ts`, `ai/interpret-output.ts`; output saved only as drafts that need human review | `test/ai/prompt-and-mock.spec.ts`, `test/ai/processor.e2e.spec.ts` | Content can still be steered; only human review mitigates it |
| T14 | Lost update or race | versions, flags, reviews | `STALE_EDIT` checks in `requirements.service.ts`, `test-cases.service.ts`, `impact/flags.service.ts`; row locks in fixed order | `test/concurrency/*.e2e.spec.ts` | none |
| T15 | AI job flooding or provider cost | provider quota | unique active-job index (`409 JOB_ALREADY_ACTIVE`, `ai/jobs.service.ts`); `AI_CONCURRENCY` (default 2); capped attempts | `test/ai/jobs.e2e.spec.ts` | No per-user rate limit on AI requests (none found in `ai/` or `env.ts`) |
| T16 | Clickjacking | UI | none | none | Add `X-Frame-Options` or CSP `frame-ancestors` |

## Open security gaps (feed `evidence/quality/OPEN_DEFECTS.md`)
T4 in-memory limiter; T6 no server-side logout revocation; T7 and T16 no security headers; T11 no CI secret scan; T15 no per-user AI limit.

## To close the verification gap (needs PostgreSQL)
```
cd apps/api
npx jest --runInBand test/permissions test/auth test/core 2>&1 | tee ../../evidence/security/security-suites.txt
```
