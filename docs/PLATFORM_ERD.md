# SpecTrace AI: Platform ERD (v1.0)

Status: **part 1 approved on 2026-12-06** (including skipping NFKC in `title_key`). **Part 2 (sections 10-16) approved on 2026-12-06,** including the section 16 amendments and the section 17 decisions (stale = any open flag on any version; whole-requirement links and rejected versions do not count as coverage; database-level review atomicity). Where part 2 section 16 amends a part 1 table or constraint, section 16 wins. Part 1 covers entities, the data dictionary, relationships, the current-version pointer and title uniqueness. **Part 2 (sections 10-17, approved)** covers database-versus-service integrity rules, the index plan, derived values, Prisma migration strategy and seed data.

Sources: `PLATFORM_DEFINITIONS.md` v0.2, `PLATFORM_PERMISSIONS.md` v0.2, `PLATFORM_SCOPE.md` v0.2. Target: PostgreSQL 16 with Prisma.

**Conventions**
- Prisma models are PascalCase with camelCase fields. Tables and columns are mapped to snake_case (`@@map`, `@map`). Tables below use the snake_case names.
- Every table has `id uuid PK DEFAULT gen_random_uuid()` (except `membership`) and `created_at timestamptz NOT NULL DEFAULT now()`. Mutable tables also have `updated_at`. These are left out of the dictionary unless they matter.
- Postgres enums for roles, statuses and types.
- **Prisma compatibility rule:** use only what Prisma can model natively (plain and composite unique constraints, composite FKs), plus CHECK constraints and triggers added by hand in migration SQL, which Prisma does not diff. Avoid expression indexes, partial unique indexes, deferrable FKs and `NULLS NOT DISTINCT`, because Prisma cannot express them and reports drift.

---

## 1. Enums

| Enum | Values |
|---|---|
| `project_role` | owner, requirements_engineer, qa_engineer, reviewer |
| `project_status` | active, archived |
| `requirement_status` | draft, active, archived |
| `test_case_lifecycle` | active, archived |
| `test_case_version_status` | draft, approved, rejected |
| `test_case_source` | manual, ai |
| `review_decision` | approved, rejected |
| `impact_flag_status` | open, resolved |
| `impact_flag_decision` | still_valid, needs_update, obsolete |
| `ai_job_type` | analysis, generation |
| `ai_job_status` | queued, processing, completed, failed |
| `audit_entity_type` | project, membership, requirement, requirement_version, test_case, test_case_version, test_link, review, impact_flag, ai_job |

---

## 2. ER diagrams

### 2a. Identity, projects, membership
```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : "has"
  PROJECT ||--|{ MEMBERSHIP : "has (>=1 owner)"
  USER ||--o{ PROJECT : "created"
  USER {
    uuid id PK
    text email UK "stored lowercased"
    text password_hash
    text display_name
    timestamptz created_at
  }
  PROJECT {
    uuid id PK
    text name
    project_status status
    uuid created_by_id FK
    timestamptz archived_at
  }
  MEMBERSHIP {
    uuid project_id PK,FK
    uuid user_id PK,FK
    project_role_array roles "cardinality >= 1"
    uuid added_by_id FK
  }
```

### 2b. Requirements, test cases, links, reviews, flags
```mermaid
erDiagram
  PROJECT ||--o{ REQUIREMENT : "owns"
  REQUIREMENT ||--|{ REQUIREMENT_VERSION : "versions"
  REQUIREMENT_VERSION ||--|{ ACCEPTANCE_CRITERION : "has"
  PROJECT ||--o{ TEST_CASE : "owns"
  TEST_CASE ||--|{ TEST_CASE_VERSION : "versions"
  TEST_CASE_VERSION ||--o{ TEST_LINK : "links"
  REQUIREMENT ||--o{ TEST_LINK : "target"
  REQUIREMENT_VERSION ||--o{ TEST_LINK : "linked at (req_id, version_number)"
  TEST_CASE_VERSION ||--o| REVIEW : "reviewed once"
  TEST_CASE_VERSION ||--o{ IMPACT_FLAG : "flagged"
  REQUIREMENT ||--o{ IMPACT_FLAG : "changed"
  REQUIREMENT {
    uuid id PK
    uuid project_id FK
    text title
    text title_key "UK with project_id"
    requirement_status status
    requirement_status status_before_archive
    int current_version_number
    int next_criterion_number
  }
  REQUIREMENT_VERSION {
    uuid id PK
    uuid project_id FK
    uuid requirement_id FK
    int version_number "UK with requirement_id"
    text title
    text statement
    uuid created_by_id FK
  }
  ACCEPTANCE_CRITERION {
    uuid id PK
    uuid requirement_version_id FK
    text code "AC-01"
    int number
    text text
    int position
  }
  TEST_CASE {
    uuid id PK
    uuid project_id FK
    test_case_lifecycle lifecycle
    int current_version_number
  }
  TEST_CASE_VERSION {
    uuid id PK
    uuid project_id FK
    uuid test_case_id FK
    int version_number
    test_case_version_status status
    test_case_source source
    uuid created_by_id FK
    uuid ai_job_id FK
  }
  TEST_LINK {
    uuid id PK
    uuid project_id FK
    uuid test_case_version_id FK
    uuid requirement_id FK
    text criterion_code "null = whole requirement"
    int linked_at_requirement_version FK
  }
  REVIEW {
    uuid id PK
    uuid project_id FK
    uuid test_case_version_id FK,UK
    uuid reviewer_id FK
    review_decision decision
    text feedback
  }
  IMPACT_FLAG {
    uuid id PK
    uuid project_id FK
    uuid test_case_version_id FK
    uuid requirement_id FK
    int from_requirement_version FK
    int to_requirement_version FK
    jsonb changed_criteria
    impact_flag_status status
    impact_flag_decision decision
    boolean open_marker
    uuid resolved_by_id FK
  }
```

### 2c. AI jobs and audit events
```mermaid
erDiagram
  PROJECT ||--o{ AI_JOB : "has"
  REQUIREMENT_VERSION ||--o{ AI_JOB : "target"
  USER ||--o{ AI_JOB : "requested"
  AI_JOB ||--o{ TEST_CASE_VERSION : "generated drafts"
  PROJECT ||--o{ AUDIT_EVENT : "logs"
  USER ||--o{ AUDIT_EVENT : "actor"
  AI_JOB {
    uuid id PK
    uuid project_id FK
    uuid requirement_id FK
    uuid target_requirement_version_id FK
    uuid requested_by_id FK
    ai_job_type type
    ai_job_status status
    smallint attempts
    jsonb result
    boolean active_marker
  }
  AUDIT_EVENT {
    uuid id PK
    uuid project_id FK
    uuid actor_id FK
    audit_entity_type entity_type
    uuid entity_id "polymorphic, no FK"
    text action
    jsonb data
    timestamptz created_at
  }
```

---

## 3. Data dictionary

NN = NOT NULL.

### user
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| email | text | NN | | UNIQUE. The service trims and lowercases it. Also `CHECK (email = lower(btrim(email)))`. |
| password_hash | text | NN | | argon2id |
| display_name | text | NN | | CHECK length 1-100 |

No role column (R-2).

### project
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| name | text | NN | | CHECK length 1-200 |
| description | text | null | | |
| status | project_status | NN | 'active' | |
| created_by_id | uuid | NN | | FK user |
| archived_at | timestamptz | null | | CHECK (status='archived') = (archived_at IS NOT NULL) |

### membership
**Roles are stored as an enum array (`project_role[]`) on the membership row, not in a join table.** Permissions are the union of a member's roles, so one row read per request is exactly what the guard needs. Prisma supports enum lists on Postgres. The last-owner check is `'owner' = ANY(roles)` under `SELECT ... FOR UPDATE` on the project's memberships. A join table would add a second table to lock and keep in sync with no benefit at 4 fixed roles.

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | PK part, FK project |
| user_id | uuid | NN | | PK part, FK user; index on (user_id) for `GET /projects` |
| roles | project_role[] | NN | | CHECK cardinality(roles) BETWEEN 1 AND 4; service removes duplicates |
| added_by_id | uuid | null | | FK user; null for the creator |

PK is (project_id, user_id); no surrogate id.

### requirement
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | FK project. Also UNIQUE(project_id, id) for composite FKs. |
| title | text | NN | | Mirrors the current version's title, for search |
| title_key | text | NN | | UNIQUE(project_id, title_key); see section 6 |
| status | requirement_status | NN | 'draft' | |
| status_before_archive | requirement_status | null | | CHECK (status='archived') = (status_before_archive IS NOT NULL) AND status_before_archive <> 'archived' |
| current_version_number | int | NN | 1 | CHECK >= 1. Also the `expectedVersion` token. |
| next_criterion_number | int | NN | 1 | CHECK >= 1; only ever goes up |
| created_by_id | uuid | NN | | FK user |
| archived_at | timestamptz | null | | |

Index on (project_id, status, updated_at DESC).

### requirement_version (immutable)
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | Composite FK (project_id, requirement_id) to requirement(project_id, id) |
| requirement_id | uuid | NN | | |
| version_number | int | NN | | UNIQUE(requirement_id, version_number) |
| title | text | NN | | |
| statement | text | NN | | |
| change_note | text | null | | |
| created_by_id | uuid | NN | | FK user |

A trigger blocks every UPDATE and DELETE.

### acceptance_criterion (immutable, belongs to one version)
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| requirement_version_id | uuid | NN | | FK requirement_version |
| number | int | NN | | CHECK >= 1 |
| code | text | NN | | UNIQUE(requirement_version_id, code); CHECK code ~ '^AC-[0-9]{2,}$'; server-assigned from `next_criterion_number` |
| text | text | NN | | CHECK length >= 1 |
| position | int | NN | | UNIQUE(requirement_version_id, position) |

No `project_id` here: no route resolves a criterion by id; criteria are always read through their version.

### test_case
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | FK project. Also UNIQUE(project_id, id). |
| lifecycle | test_case_lifecycle | NN | 'active' | |
| current_version_number | int | NN | 1 | CHECK >= 1 |
| created_by_id | uuid | NN | | FK user |
| archived_at | timestamptz | null | | CHECK (lifecycle='archived') = (archived_at IS NOT NULL) |

### test_case_version
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | Composite FK (project_id, test_case_id) to test_case(project_id, id) |
| test_case_id | uuid | NN | | |
| version_number | int | NN | | UNIQUE(test_case_id, version_number) |
| title | text | NN | | |
| preconditions | text | null | | |
| steps | jsonb | NN | | Array of {action, expected}, validated with Zod |
| expected_result | text | NN | | |
| status | test_case_version_status | NN | 'draft' | |
| source | test_case_source | NN | 'manual' | |
| created_by_id | uuid | NN | | FK user; for AI drafts this is the job's requester (R-7) |
| ai_job_id | uuid | null | | FK ai_job; CHECK (source='ai') = (ai_job_id IS NOT NULL) |

The immutability trigger allows exactly one UPDATE: `status` from `draft` to `approved` or `rejected`. All DELETEs are blocked.

### test_link
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | Composite FK (project_id, requirement_id) to requirement(project_id, id); keeps links inside the project |
| test_case_version_id | uuid | NN | | FK test_case_version |
| requirement_id | uuid | NN | | |
| criterion_code | text | null | | Null = whole requirement; the service checks the code exists in the linked version |
| linked_at_requirement_version | int | NN | | Composite FK (requirement_id, linked_at_requirement_version) to requirement_version(requirement_id, version_number) |

A trigger allows UPDATE of `linked_at_requirement_version` only, and only to a higher value (flag service, `still_valid` resolution; X5). Duplicate (version, requirement, code) links are rejected in DTO validation; links are inserted only in the transaction that creates their immutable version, so there is no concurrent writer. Index on (requirement_id).

### review (insert-only)
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | FK project |
| test_case_version_id | uuid | NN | | FK, UNIQUE: one review per version; the database backstop for the parallel-review race |
| reviewer_id | uuid | NN | | FK user |
| decision | review_decision | NN | | |
| feedback | text | null | | CHECK decision='approved' OR length(btrim(feedback)) > 0 |

### impact_flag
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | Composite FK (project_id, requirement_id) to requirement |
| test_case_version_id | uuid | NN | | FK test_case_version |
| requirement_id | uuid | NN | | |
| from_requirement_version | int | NN | | Composite FK (requirement_id, from_requirement_version) to requirement_version |
| to_requirement_version | int | NN | | Same composite FK; CHECK to > from |
| changed_criteria | jsonb | NN | '[]' | Array of {code, change: added/removed/reworded}; merged on dedup |
| status | impact_flag_status | NN | 'open' | |
| open_marker | boolean | null | true | UNIQUE(test_case_version_id, requirement_id, open_marker) |
| decision | impact_flag_decision | null | | |
| note | text | null | | CHECK decision IS NULL OR decision='still_valid' OR length(btrim(note)) > 0 |
| resolved_by_id | uuid | null | | FK user |
| resolved_at | timestamptz | null | | |

**`open_marker`:** `true` while the flag is open, NULL once resolved. Postgres treats NULLs as distinct in unique constraints, so resolved flags never collide while two open flags for the same (version, requirement) do. This gives the effect of a partial unique index using only constraints Prisma supports. Extra CHECK:

```sql
(status='open' AND open_marker AND decision IS NULL AND resolved_by_id IS NULL AND resolved_at IS NULL)
OR (status='resolved' AND open_marker IS NULL AND decision IS NOT NULL AND resolved_by_id IS NOT NULL AND resolved_at IS NOT NULL)
```

Indexes on (project_id, status) and (requirement_id).

### ai_job
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | Composite FK (project_id, requirement_id) to requirement |
| requirement_id | uuid | NN | | Denormalised so the worker can check archive status |
| target_requirement_version_id | uuid | NN | | FK requirement_version |
| requested_by_id | uuid | NN | | FK user |
| type | ai_job_type | NN | | |
| status | ai_job_status | NN | 'queued' | |
| requested_count | smallint | null | | Generation jobs: 1 to 10. Write the check as `CASE WHEN type='generation' THEN requested_count BETWEEN 1 AND 10 ELSE requested_count IS NULL END`, so a NULL cannot slip past the check |
| attempts | smallint | NN | 0 | CHECK 0 <= attempts <= max_attempts |
| max_attempts | smallint | NN | 3 | |
| error_code | text | null | | |
| error_message | text | null | | Sanitized |
| result | jsonb | null | | |
| provider, model | text | null | | |
| active_marker | boolean | null | true | UNIQUE(target_requirement_version_id, type, active_marker); set NULL on completion or failure (`JOB_ALREADY_ACTIVE`) |
| queued_at / started_at / finished_at | timestamptz | NN / null / null | now() | |

CHECK `(status IN ('queued','processing')) = (active_marker IS NOT NULL)`. Index on (project_id, status, type). CHECK `ai_job_terminal_state`: only a finished job has `finished_at`; a completed one has a `result` and no `error_code`, a failed one the reverse. Trigger `ai_job_guard`: no DELETE, a finished job is final, the identity columns never change, and the only moves are queued to processing (attempts + 1) and processing to queued, completed or failed (migration 0005).

### audit_event (append-only)
| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| project_id | uuid | NN | | FK project |
| actor_id | uuid | null | | FK user; null = system event; worker events use the requester |
| entity_type | audit_entity_type | NN | | |
| entity_id | uuid | NN | | No FK (polymorphic) |
| action | text | NN | | Dot notation, e.g. `requirement.version_created`; validated against a constant in `packages/shared`, not an enum, so new actions need no migration |
| data | jsonb | NN | '{}' | Diff or summary |

A trigger raises on any UPDATE or DELETE. Indexes on (project_id, created_at DESC, id) and (entity_type, entity_id).

---

## 4. Relationships and ON DELETE

**Policy:** every FK is `onDelete: Restrict` and `onUpdate: Restrict`. Nothing cascades. No hard-delete endpoint exists for projects, requirements, test cases or users; archive replaces delete (D7). Version, review, flag, job and audit rows are history, so a delete must fail loudly rather than silently erase them.

| FK | Cardinality |
|---|---|
| membership.project_id to project | project 1 : N memberships (at least 1, service-enforced) |
| membership.user_id to user | user 1 : N. Leaving a project deletes the membership row directly. |
| membership.added_by_id, project.created_by_id to user | N : 1 |
| requirement.project_id to project | 1 : N |
| requirement_version (project_id, requirement_id) to requirement | 1 : N, at least 1 |
| acceptance_criterion.requirement_version_id to requirement_version | 1 : N, at least 1 (service-enforced) |
| test_case.project_id to project | 1 : N |
| test_case_version (project_id, test_case_id) to test_case | 1 : N, at least 1 |
| test_case_version.ai_job_id to ai_job | job 1 : 0..10 drafts |
| test_link.test_case_version_id to test_case_version | 1 : N (0 allowed) |
| test_link (project_id, requirement_id) to requirement | 1 : N |
| test_link (requirement_id, linked_at_requirement_version) to requirement_version | N : 1 |
| review.test_case_version_id to test_case_version | 1 : 0..1 |
| impact_flag.test_case_version_id to test_case_version | 1 : N (at most 1 open per requirement) |
| impact_flag (project_id, requirement_id) to requirement, and from/to version composite FKs | N : 1 |
| ai_job.target_requirement_version_id to requirement_version; ai_job (project_id, requirement_id) to requirement | N : 1 |
| every `*_by_id`, `reviewer_id`, `actor_id` to user | N : 1 |
| audit_event.project_id to project | 1 : N |

**Why composite FKs:** `(project_id, parent_id)` FKs make the denormalised `project_id` provably equal to its parent's project. A version or link can never claim the wrong project, which closes an IDOR hole at the database level. In Prisma: `@@unique([projectId, id])` on the parent and `@relation(fields: [projectId, requirementId], references: [projectId, id])` on the child.

---

## 5. Current-version pointer

**Decision:** an integer `current_version_number` on `requirement` and `test_case`. No `current_version_id` FK.

- **Resolving it:** `WHERE requirement_id = $1 AND version_number = r.current_version_number`, one lookup through the existing unique index.
- **No circular FK:** there is no FK from parent back to child, so no chicken-and-egg insert. Creation is one ordered transaction: insert the parent with `current_version_number = 1`, then version 1 and its criteria. A deferrable constraint would be drift in Prisma, and a nullable FK would leave a window with no version.
- **It is the `expectedVersion` token (D6).** An edit runs:
  ```sql
  UPDATE requirement
  SET current_version_number = current_version_number + 1, ...
  WHERE id = $1 AND current_version_number = $expected
  ```
  Zero rows returns 409 `STALE_EDIT`. This single conditional update serialises concurrent edits and allocates the next version number; the version row is then inserted with that number in the same transaction. `UNIQUE(requirement_id, version_number)` is a second guard.
- **"Is current" checks** (`NOT_CURRENT` for reviews and generation) compare `version.version_number = parent.current_version_number`.
- **Trade-off:** the database does not prove the pointed-to row exists. Accepted, because version rows are never deleted (trigger plus RESTRICT), the pointer moves only inside the transaction that inserts the version, and an integration test asserts every parent has a matching version row.

---

## 6. Unique requirement title per project

**Decision:** an app-maintained `requirement.title_key text NOT NULL` with a plain `@@unique([projectId, titleKey])`.

- **Key function** (one shared function in `packages/shared`): trim, collapse whitespace runs to a single space, lowercase. Computed on create and on every edit that changes the title. **Skip NFKC** (the agent's recommendation) so the database CHECK below can mirror the function exactly.
- **Safety net:** `CHECK (title_key = lower(regexp_replace(btrim(title), '\s+', ' ', 'g')))`.
- **Violations:** the service catches Prisma `P2002` on this constraint and returns 409 `DUPLICATE_TITLE`. Two concurrent creates cannot both succeed.
- **Search** uses the same key (`title_key ILIKE`).
- **Archived requirements keep their title,** so a restore can never clash.
- **Rejected:** a unique expression index (Prisma drift), `citext` (does not collapse inner whitespace), generated columns (Prisma needs `Unsupported`).

---

## 7. Raw-SQL migration items (drift-safe)

1. All CHECK constraints above.
2. Full lock-down triggers (no UPDATE or DELETE) on `requirement_version` and `acceptance_criterion`.
3. Trigger on `test_case_version`: only `status` may change, only from `draft`; no DELETE.
4. Trigger on `test_link`: only `linked_at_requirement_version` may change, and only upward.
5. Append-only triggers on `audit_event` and `review`.

---

## 8. Gaps spotted while writing this (to resolve in part 2)

| # | Gap | Proposed fix |
|---|---|---|
| G1 | `membership` has no `id`, but audit events need a `uuid entity_id` for membership changes. | Use the member's `user_id` as `entity_id` with `project_id` identifying the project, and document it. |
| G2 | The test-case version trigger allows `draft` to `approved/rejected`, and the review insert must change that status in the same transaction. | Make that a service rule and add a test that the two always happen together. |
| G3 | Test-case title lives on the version, so list search needs a join to the current version. | Part 2: add an index on the version title or a mirrored `title` on `test_case`, as `requirement` does. |
| G4 | The flag dedup merge (update `to_requirement_version` and `changed_criteria` on an open flag) is an UPDATE to `impact_flag`, which is mutable, so it is allowed; but the CHECK `to > from` must still hold after the merge. | Covered by the existing CHECK; add a service test. |
| G5 | `requested_count` check can pass on NULL if written naively. | Use the CASE form in the dictionary. |

---

## 9. Open decisions

1. Approve part 1 as the schema baseline.
2. Skip NFKC in `title_key` so the CHECK can mirror it (section 6).
3. Resolve G1 (membership audit `entity_id`) and G3 (test-case title for search).
4. Start part 2: integrity rules (database vs service), index plan matched to routes, derived values (stale, uncovered criteria, pending reviews, `noEligibleReviewer`), Prisma migration strategy and seed data.

---
---

# PART 2: Integrity, indexes, derived values, Prisma, seed (draft)

## 10. Integrity rules: database vs service

| Invariant | Database mechanism | Service mechanism and locking |
|---|---|---|
| requirement_version and acceptance_criterion are immutable | `forbid_change()` trigger on UPDATE and DELETE | None. Edits insert new rows. |
| test_case_version: only status changes, draft to approved/rejected | `tcv_guard` trigger; also requires a matching review row | Conditional UPDATE `WHERE status='draft'` |
| test_link: only linked_at changes, upward only | `test_link_guard` trigger | Flag service only (`still_valid`) |
| audit_event and review are append-only | `forbid_change()` | No update or delete code paths |
| One open flag per (test version, requirement) | UNIQUE(test_case_version_id, requirement_id, open_marker) plus `CHECK (open_marker)` | Merge with `updateMany WHERE status='open'`; if 0 rows, create (no retry; see G4) |
| One review per version | UNIQUE(test_case_version_id) | P2002 maps to `ALREADY_REVIEWED` |
| One active AI job per (requirement version, type) | UNIQUE(target_requirement_version_id, type, active_marker) plus `CHECK (active_marker)` | P2002 maps to `JOB_ALREADY_ACTIVE` |
| Criterion code unique and well-formed | UNIQUE(rv_id, code), UNIQUE(rv_id, number), CHECK on format | Code assigned from `next_criterion_number` inside the edit's conditional UPDATE |
| Link targets in the same project | Composite FKs (project_id, requirement_id) and (project_id, test_case_version_id) | DTO check plus a `FOR SHARE` read of the requirement rows, then 400 `INVALID_LINK_TARGET`; the criterion code must exist in the current requirement version |
| At least one owner | Deferred constraint trigger as a backstop (does not stop races alone) | Last-owner transaction below |
| No self-review | None | Compare `created_by_id` with the caller, after locking |
| Review only on a draft, current version | `tcv_guard` (draft only) | Lock `test_case FOR UPDATE`, then compare version_number with current_version_number |
| Archived project, requirement or test case blocks writes | None | Every mutating transaction reads `project FOR SHARE`; conditional UPDATEs include `AND status <> 'archived'`; on 0 rows re-read once to pick the error code in the check order |
| expectedVersion | UNIQUE(parent_id, version_number) as second guard | `UPDATE ... WHERE id=$1 AND current_version_number=$exp AND status<>'archived'` |

**Stale-link race (new rule).** A test-case version could link a requirement at version N and commit after the edit to N+1 already ran its impact diff, so it would never be flagged. Four operations therefore run `SELECT id, current_version_number FROM requirement WHERE id = ANY($ids) FOR SHARE` before writing links: test-case create, test-case edit, the AI worker's draft save, and flag resolve with `still_valid`. `FOR SHARE` conflicts with the edit's UPDATE, so the two serialize. `linked_at_requirement_version` is set from that locked read. If the AI worker's target version is no longer current, the job fails with `NOT_CURRENT`.

### Trigger SQL (migration `0003_integrity_triggers`)
```sql
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is forbidden', TG_OP, TG_TABLE_NAME USING ERRCODE = 'ST001';
END $$;
CREATE TRIGGER requirement_version_immutable BEFORE UPDATE OR DELETE ON requirement_version
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER acceptance_criterion_immutable BEFORE UPDATE OR DELETE ON acceptance_criterion
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_event_append_only BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER review_append_only BEFORE UPDATE OR DELETE ON review
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE OR REPLACE FUNCTION tcv_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'tcv delete forbidden' USING ERRCODE='ST001'; END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'only status may change' USING ERRCODE='ST001'; END IF;
  IF NOT (OLD.status = 'draft' AND NEW.status IN ('approved','rejected')) THEN
    RAISE EXCEPTION 'illegal status transition' USING ERRCODE='ST001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM review r WHERE r.test_case_version_id = NEW.id
                 AND r.decision::text = NEW.status::text) THEN
    RAISE EXCEPTION 'status change needs matching review' USING ERRCODE='ST001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tcv_guard BEFORE UPDATE OR DELETE ON test_case_version
  FOR EACH ROW EXECUTE FUNCTION tcv_guard();

CREATE OR REPLACE FUNCTION test_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'link delete forbidden' USING ERRCODE='ST001'; END IF;
  IF (to_jsonb(NEW) - 'linked_at_requirement_version')
     IS DISTINCT FROM (to_jsonb(OLD) - 'linked_at_requirement_version')
     OR NEW.linked_at_requirement_version <= OLD.linked_at_requirement_version THEN
    RAISE EXCEPTION 'link may only advance linked_at' USING ERRCODE='ST001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_link_guard BEFORE UPDATE OR DELETE ON test_link
  FOR EACH ROW EXECUTE FUNCTION test_link_guard();

-- G2 backstop: at commit, every new review must match its version's status
CREATE OR REPLACE FUNCTION review_status_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM test_case_version v WHERE v.id = NEW.test_case_version_id
                 AND v.status::text = NEW.decision::text) THEN
    RAISE EXCEPTION 'review without status change' USING ERRCODE='ST001'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER review_status_consistent AFTER INSERT ON review
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION review_status_consistent();
```
Notes:
- **No `updated_at` on version tables.** Prisma's `@updatedAt` would write that column and `tcv_guard` would reject the update.
- **SQLSTATE `ST001` maps to HTTP 500.** These triggers are backstops; hitting one means a service bug.
- **Deferred constraint triggers are drift-safe.** Part 1 bans deferrable FKs because Prisma diffs FKs; Prisma never diffs triggers.

### Review transaction (route 33)
```
BEGIN;
SELECT status FROM project WHERE id=$p FOR SHARE;                -- PROJECT_ARCHIVED
SELECT tc.lifecycle, tc.current_version_number, v.version_number, v.status, v.created_by_id
  FROM test_case tc JOIN test_case_version v ON v.test_case_id = tc.id
  WHERE v.id = $tcv FOR UPDATE OF tc;                            -- serializes with edits and archive
-- check in order: SELF_REVIEW, ALREADY_REVIEWED (status<>'draft'), NOT_CURRENT, TEST_CASE_ARCHIVED
INSERT INTO review(...) VALUES (...);                            -- P2002 -> ALREADY_REVIEWED
UPDATE test_case_version SET status=$decision WHERE id=$tcv AND status='draft';  -- 0 rows -> ALREADY_REVIEWED
INSERT INTO audit_event(... 'test_case_version.reviewed' ...);
COMMIT;                                                          -- deferred trigger checks here
```
The review row must be inserted before the status UPDATE, because `tcv_guard` checks that the review exists.

### Last-owner transaction (routes 13 and 14)
```
BEGIN;
SELECT status FROM project WHERE id=$p FOR SHARE;
SELECT user_id, roles FROM membership WHERE project_id=$p ORDER BY user_id FOR UPDATE;
-- in memory: apply the change; if no row still has 'owner' -> ROLLBACK, 409 LAST_OWNER
UPDATE membership SET roles=$new WHERE project_id=$p AND user_id=$u;   -- or DELETE
INSERT INTO audit_event(entity_type='membership', entity_id=$u, data={before, after});
-- warning NO_REVIEWER if no remaining row has 'reviewer'
COMMIT;
```
`ORDER BY user_id` gives a fixed lock order and avoids deadlocks. A deferred backstop trigger `membership_has_owner` fires AFTER UPDATE OR DELETE on membership and raises if no owner remains for `OLD.project_id`.

---

## 11. Index plan

**G3 decided:** mirror `title text NOT NULL` and `current_status test_case_version_status NOT NULL` onto `test_case`.
- Trigger `sync_test_case_mirror` (AFTER INSERT OR UPDATE OF status ON test_case_version) runs `UPDATE test_case SET title=NEW.title, current_status=NEW.status WHERE id=NEW.test_case_id AND current_version_number=NEW.version_number`. The service also writes both columns when it creates the test case.
- This keeps the test-case list a single-table query with no join. Title search uses `ILIKE` (Prisma `contains` with `mode: 'insensitive'`) backed by a pg_trgm GIN index.

**Paging:** offset paging, pageSize at most 100, every list has a stable sort ending in `id`.

| Route | Query shape | Index |
|---|---|---|
| 15 requirement list | `project_id`, optional `status`, `title_key` search, `ORDER BY updated_at DESC, id DESC` | `requirement(project_id, status, updated_at DESC, id DESC)`, `requirement(project_id, updated_at DESC, id DESC)`, GIN `title_key gin_trgm_ops` |
| 15 hasStaleTests | EXISTS open flag for the requirement | `impact_flag(requirement_id, status)` |
| 17, 20 requirement links | `test_link WHERE requirement_id` | `test_link(requirement_id, criterion_code)`, `test_link(test_case_version_id)` |
| 25 test-case list | `project_id, lifecycle, current_status`, `title ILIKE`, stale EXISTS, requirementId EXISTS | `test_case(project_id, lifecycle, current_status, updated_at DESC, id DESC)`, GIN `title gin_trgm_ops`, `impact_flag(test_case_id, status)` |
| 35 flag list | `project_id, status`, optional requirementId or testCaseId | `impact_flag(project_id, status, created_at DESC, id DESC)` plus the two above |
| 41 AI jobs | `project_id, status, type` | `ai_job(project_id, status, type, queued_at DESC, id DESC)`; worker uses `ai_job(status, queued_at)` |
| 43 audit | `project_id`, optional entity filter, newest first | `audit_event(project_id, created_at DESC, id DESC)`, `audit_event(project_id, entity_type, entity_id, created_at DESC)` (replace the unscoped part 1 indexes) |
| 42 dashboard | counts | the above plus `test_case_version(project_id, status)` |
| 6 projects | memberships by user | `membership(user_id)` |

- **New denormalised column:** `impact_flag.test_case_id`, with composite FK (test_case_id, test_case_version_id) to test_case_version(test_case_id, id). It serves the testCaseId filter and the stale check.
- **Search terms:** the service normalises them with the shared title-key function and escapes `\`, `%` and `_`. Do not assume Prisma `contains` escapes wildcards; add a test with `%` in the term.
- **Raw SQL is only needed for `CREATE EXTENSION pg_trgm`.** All indexes are Prisma-declarable (GIN with `ops: raw("gin_trgm_ops")`; verify syntax on the pinned Prisma version).

---

## 12. Derived values (computed live, no caching)

The largest table is a few thousand rows, so each query is a single indexed statement.

**Which versions get flagged:** the impact diff flags only the **current versions of active test cases** that link the edited requirement.

**Stale test case** (any version, so a QA edit cannot silently clear staleness; a Reviewer must resolve the flag):
```sql
EXISTS (SELECT 1 FROM impact_flag f WHERE f.test_case_id = tc.id AND f.status = 'open')
```

**hasStaleTests on a requirement:**
```sql
EXISTS (SELECT 1 FROM impact_flag f JOIN test_case tc ON tc.id = f.test_case_id
        WHERE f.requirement_id = r.id AND f.status = 'open' AND tc.lifecycle = 'active')
```

**Uncovered criteria:**
```sql
SELECT ac.* FROM requirement r
JOIN requirement_version rv ON rv.requirement_id = r.id AND rv.version_number = r.current_version_number
JOIN acceptance_criterion ac ON ac.requirement_version_id = rv.id
WHERE r.project_id = $p AND r.status <> 'archived'
  AND NOT EXISTS (
    SELECT 1 FROM test_link l
    JOIN test_case_version v ON v.id = l.test_case_version_id
    JOIN test_case tc ON tc.id = v.test_case_id AND v.version_number = tc.current_version_number
    WHERE l.requirement_id = r.id AND l.criterion_code = ac.code
      AND tc.lifecycle = 'active' AND v.status <> 'rejected')
```
Two things do not count as coverage: whole-requirement links (`criterion_code` NULL, otherwise nothing would ever be uncovered) and rejected versions.

**Pending reviews:**
```sql
SELECT v.* FROM test_case_version v
JOIN test_case tc ON tc.id = v.test_case_id AND v.version_number = tc.current_version_number
JOIN project p ON p.id = v.project_id
WHERE v.project_id = $p AND v.status = 'draft' AND tc.lifecycle = 'active' AND p.status = 'active'
  AND NOT (EXISTS (SELECT 1 FROM test_link l WHERE l.test_case_version_id = v.id)
           AND NOT EXISTS (SELECT 1 FROM test_link l JOIN requirement r ON r.id = l.requirement_id
                           WHERE l.test_case_version_id = v.id AND r.status <> 'archived'))
```
A draft is excluded only when **all** its links point at archived requirements. A draft with no links still counts. This affects the count only; a draft in that state can still be reviewed.

**noEligibleReviewer** (only the `reviewer` role grants review; Owner does not):
```sql
NOT EXISTS (SELECT 1 FROM membership m WHERE m.project_id = $p AND 'reviewer' = ANY(m.roles))
```
The dashboard also returns `draftsWithoutEligibleReviewer`, counting pending reviews where:
```sql
NOT EXISTS (SELECT 1 FROM membership m WHERE m.project_id = $p
            AND 'reviewer' = ANY(m.roles) AND m.user_id <> v.created_by_id)
```
- AI drafts are covered because `created_by_id` is the job requester.
- An author who left the project: any reviewer is eligible.
- An Owner+Reviewer who is the only reviewer: their own drafts are counted here while `noEligibleReviewer` stays false.

**Failed AI jobs:** `status = 'failed' AND finished_at > now() - interval '7 days'`, plus the latest 5 with `error_code`. The full list is route 41.

---

## 13. Prisma strategy

**Declare in `schema.prisma`:** models and enums (including enum arrays), `@map`/`@@map`, PKs, uniques and composite uniques, composite FKs with `onDelete: Restrict, onUpdate: Restrict`, and every index including sort orders and GIN.

**Hand-written SQL (never diffed by Prisma):** `pg_trgm`, all CHECK constraints, all trigger functions and triggers.

**Migration order**
1. `0001_init`: `prisma migrate dev --create-only`, then add `CREATE EXTENSION IF NOT EXISTS pg_trgm;` as the first line (the GIN indexes need it).
2. `0002_checks`: an empty `--create-only` migration holding every CHECK.
3. `0003_integrity_triggers`: the section 10 triggers, `membership_has_owner` and `sync_test_case_mirror`.
4. Later schema changes are generated normally; any new raw SQL goes in its own `--create-only` migration.

Use `CREATE OR REPLACE FUNCTION` and `DROP TRIGGER IF EXISTS` so the SQL is re-runnable while drafting. Never edit an applied migration (its checksum would no longer match).

**Drift protection**
- Triggers and CHECKs survive later migrations: Prisma neither introspects nor drops them, and the shadow database replays them from history.
- Because Prisma never reports a missing trigger, add an integration test that asserts the expected names exist in `pg_trigger` and `pg_constraint` and tries a forbidden UPDATE on each guarded table.
- **Forbid `prisma db push`** (it skips migrations, so triggers are never created): state it in CONTRIBUTING and guard it with an npm script.
- Use `prisma migrate deploy` in CI and production.

**Shadow database:** the dev role needs CREATEDB (the Docker superuser has it). `pg_trgm` is a trusted extension on PG13+, so the shadow database can create it. Configure the shadow URL wherever the pinned Prisma version reads datasource settings.

**Test database (Supertest)**
- Separate `spectrace_test` database; run `migrate deploy` once in Jest `globalSetup`; run with `--runInBand`.
- `beforeEach`: one `TRUNCATE <all tables except _prisma_migrations> RESTART IDENTITY CASCADE`. Row triggers do not fire on TRUNCATE. Do not add TRUNCATE triggers; in production the app role is denied TRUNCATE instead.
- Tests build data with factory helpers; the demo seed is not used in tests.

**Transactions**
- Interactive `prisma.$transaction(async tx => ..., { timeout: 10000, maxWait: 5000 })` at the default READ COMMITTED.
- Row locks (`FOR UPDATE`, `FOR SHARE`) go through `tx.$queryRaw`; Prisma has no locking API.
- Conditional updates use `tx.x.updateMany({ where: {...guards} })` and check `.count`, which keeps them typed.
- Map P2002 by `meta.target` constraint name to `DUPLICATE_TITLE`, `ALREADY_REVIEWED` or `JOB_ALREADY_ACTIVE`.

---

## 14. Gaps resolved

- **G1:** membership audit events use `entity_type='membership'` and `entity_id = user_id`. The project is identified by `audit_event.project_id`, and `data` holds `{userId, rolesBefore, rolesAfter}`. Route 43 filters with `entityType=membership&entityId=<userId>`. Document this in `PLATFORM_AUDIT.md`.
- **G2:** enforced in the database, not only the service. `tcv_guard` requires a matching review before the status can change; the deferred constraint trigger requires the status to match at commit. Required order: insert the review, run the conditional status UPDATE, insert the audit event. A test asserts that a lone review insert and a lone status update both fail.
- **G3:** see section 11 (mirror `title` and `current_status` onto `test_case`).
- **G4:** the flag merge is `updateMany({ where: { id, status: 'open' }, data: { toRequirementVersion: new, changedCriteria: merged } })`. `CHECK (to > from)` always holds because the new version is higher. Requirement edits are serialized by the conditional UPDATE, so two merges cannot race. If a resolve wins the race, the merge updates 0 rows and inserts a new flag instead. There is no retry on P2002: a failed statement aborts the whole Postgres transaction, so a retry could not run, and the requirement row lock already serialises writers, so a collision is a bug and surfaces as a logged 500 (amended 2026-12-07, P1 plan C-3). Merge rule: union keyed by code; a code added and then removed is dropped; added then reworded stays `added` because the code did not exist at `from`; reworded then removed becomes `removed` (amended 2026-12-07, C-10). Service tests cover both paths.

---

## 15. Seed outline (`prisma/seed.ts`, run after `migrate reset`)

**Safety and determinism**
- Refuse to run when `NODE_ENV=production`.
- The password comes from `SEED_DEMO_PASSWORD`, falling back to a constant marked dev-only; hashed with argon2id.
- Fixed v4-shaped UUIDs (`00000000-0000-4000-8000-0000000000NN`) and explicit timestamps (base date plus N minutes) so sort and paging are stable.
- Uses the same shared helpers (title key, criterion codes) and the G2 order: insert the draft, insert the review, then update the status.

**Users** (`@spectrace.test`)

| User | Roles |
|---|---|
| owner@ | Owner and Reviewer of project A |
| re@ | Requirements Engineer |
| qa@ | QA Engineer |
| reviewer@ | Reviewer |
| qarev@ | QA Engineer and Reviewer (AI-draft self-review case) |
| outsider@ | Owner of project B, not a member of A (J1 403) |

**Projects:** A "Online Banking Portal" (active); B (outsider's, 2 requirements); C (archived, owned by owner@, for `PROJECT_ARCHIVED`).

**Requirements in A:** 25 (18 active, 5 draft, 2 archived), enough for paging at pageSize 10.
- "Login lockout": 3 versions. v1 has AC-01 to AC-03; v2 rewords AC-02; v3 removes AC-02 and adds AC-04 (uncovered).
- "Password reset": 2 versions.

**Test cases in A**
- TC1: approved v1 (by qa@, reviewed by reviewer@), links Login lockout AC-02 at v2, with an **open flag** from v2 to v3.
- TC2: v1 rejected with feedback, v2 draft (pending review for J3).
- TC3: draft by owner@; reviewer@ can review it, owner@ gets `SELF_REVIEW`.
- TC4: approved, with a **resolved flag** (`still_valid`), `linked_at` advanced.
- TC5: archived through an `obsolete` resolution.
- TC6, TC7: AI drafts (`source ai`) from a completed generation job requested by qarev@.

**AI jobs:** completed analysis; completed generation (2 drafts); **failed** generation (`PROVIDER_TIMEOUT`, attempts 3/3, `active_marker` NULL).

**Audit events:** one per seeded action (about 40), enough to page.

**Journey evidence:** J1 is outsider@ getting 403 on A; J2 is re@ creating a requirement; J3 is reviewer@ approving TC2 v2.

---

## 16. Part 1 amendments (authoritative over sections 3-4)

1. `review.feedback` CHECK passes NULL feedback on reject. Use `decision='approved' OR (feedback IS NOT NULL AND length(btrim(feedback))>0)`.
2. Same NULL hole in `impact_flag.note`. Use `decision IS NULL OR decision='still_valid' OR (note IS NOT NULL AND length(btrim(note))>0)`.
3. The `impact_flag` combined CHECK passes when the flag is open and `open_marker` is NULL. Use `open_marker IS TRUE` in the open branch.
4. A marker set to `false` escapes uniqueness. Add `CHECK (open_marker)` and `CHECK (active_marker)` (NULL passes, false fails).
5. IDOR gap: `test_link`, `review` and `impact_flag` use a plain FK to `test_case_version`. Add `test_case_version UNIQUE(project_id, id)` and make those FKs composite `(project_id, test_case_version_id)`. Give `impact_flag` the `test_case_id` column with composite FK (section 11). Make `ai_job`'s FK `(requirement_id, target_requirement_version_id)` to `requirement_version(requirement_id, id)` (needs UNIQUE(requirement_id, id)), and `test_case_version`'s FK `(project_id, ai_job_id)` to `ai_job(project_id, id)` (needs UNIQUE(project_id, id)).
6. `acceptance_criterion`: add `UNIQUE(requirement_version_id, number)` and `CHECK (code = 'AC-' || lpad(number::text, greatest(2, length(number::text)), '0'))`.
7. `requirement`: add `CHECK ((status='archived') = (archived_at IS NOT NULL))`, with explicit parentheses, alongside the `status_before_archive` check.
8. Replace the part 1 requirement index and the audit `(entity_type, entity_id)` index with the tie-broken, project-scoped ones in section 11.
9. Version tables must not have `updated_at` (it would break the immutability triggers). Add this to the conventions.
10. `test_case` gains `title` and `current_status` mirrors, maintained by `sync_test_case_mirror` (G3).

---

## 17. Open decisions

1. Approve part 2 as drafted, including the amendments in section 16.
2. Confirm stale means "any open flag on any version of the test case" (section 12).
3. Confirm whole-requirement links and rejected versions do not count as coverage for "uncovered criteria".
4. Confirm the database-level G2 enforcement (review row required before status change, plus the deferred check at commit).
5. Next step after approval: scaffold the repo (the open items O2, O5, O6 in `PLATFORM_SCOPE.md`) and write `schema.prisma` and the three migrations from this ERD.

---

## 18. Deviations made while scaffolding (2026-12-06)

1. **Table `users`, not `user`:** `user` is a reserved word in Postgres. The Prisma model is still `User`.
2. **`title_key` CHECK is a normalisation backstop, not a mirror of `title`:** `lower()` and `\s` behave differently by locale, so a mirror check could reject valid titles. The migration asserts only that the key is non-empty, already lowercase, and has no tabs, newlines, double spaces or leading/trailing space. The service remains the source of truth (`titleKey()` in `packages/shared`).
3. **`impact_flag` has two composite FKs to `test_case_version`:** `(project_id, test_case_version_id)` and `(test_case_id, test_case_version_id)`, so both project and test case are provably consistent.
4. **Verification:** migrations `0001`-`0003` were applied to an embedded Postgres and 33 assertions passed (immutability, review atomicity, open-flag and active-job uniqueness, composite-FK project isolation, last-owner backstop, mirror sync). That test used Postgres 19 beta, not 16; re-run against `postgres:16` (Docker Compose) when Docker is available.

5. **Postgres 16 verification (WP0, 2026-12-06):** the integrity suite (`apps/api/test/db/integrity.spec.ts`, 30 tests) passes on PostgreSQL 16.16. It caught one real bug, fixed in migration `0002_checks`: the `ai_job_requested_count` CHECK let a NULL count through for generation jobs. The fix is `THEN (requested_count IS NOT NULL AND requested_count BETWEEN 1 AND 10)`. The migration had only run on throwaway databases, so it was edited in place.
