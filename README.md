# SpecTrace AI

Requirements and test-case management for software teams: versioned requirements with acceptance criteria, linked test cases, human review of drafts (manual or AI-generated), and impact flags when a requirement changes.

Design documents live in [`docs/`](docs): audit, definitions, permissions, scope, ERD, SRS and SDD.

## Layout

| Path | Purpose |
|---|---|
| `apps/api` | NestJS REST API, Prisma schema and migrations, demo seed |
| `apps/web` | React + Vite front end |
| `packages/shared` | Permission matrix, Zod schemas, DTO types, title-key helper (used by API and web) |
| `docker-compose.yml` | Local PostgreSQL 16 with a named volume |

## Requirements

- Node.js 22 or newer
- Docker (Docker Desktop on Windows and macOS, Docker Engine on Linux) for PostgreSQL
- Ports 3000 (API), 5173 (web) and 5432 (PostgreSQL) free

## Run it from a clean checkout

Windows (PowerShell):

```powershell
git clone https://github.com/12-AY/SpecTrace_AI.git
cd SpecTrace_AI
npm install
Copy-Item .env.example .env
npm run db:up
npm run build:shared
npm run db:generate
npm run db:deploy
npm run db:seed
```

macOS and Linux:

```sh
git clone https://github.com/12-AY/SpecTrace_AI.git
cd SpecTrace_AI
npm install
cp .env.example .env
npm run db:up
npm run build:shared
npm run db:generate
npm run db:deploy
npm run db:seed
```

Then start the API and the web app, each in its own terminal:

```sh
npm run dev:api
npm run dev:web
```

Open http://localhost:5173. The web app proxies `/api` to the API on port 3000, so there is nothing else to configure. Check the API alone at http://localhost:3000/api/health.

`.env.example` holds development-only values. Change `SESSION_SECRET` for anything that is not your own machine (32 characters or more outside development).

## Demo accounts

`npm run db:seed` creates a fixed demo dataset (the same ids every time). All accounts share one password: `SEED_DEMO_PASSWORD` from your `.env`, or `Demo!pass-dev-only-1` if it is unset. The seed refuses to run when `NODE_ENV=production`.

| Email | Roles in the demo project | Use it to |
|---|---|---|
| `owner@spectrace.test` | Owner | manage members, create requirements and test cases |
| `re@spectrace.test` | Requirements Engineer | create and edit requirements (J1, J2) |
| `qa@spectrace.test` | QA Engineer | write test cases linked to requirements |
| `reviewer@spectrace.test` | Reviewer | approve or reject drafts (J3) |
| `qarev@spectrace.test` | QA Engineer and Reviewer | see that you cannot review your own drafts |
| `outsider@spectrace.test` | none in the demo project | see the "No access" page |

`npm run db:reset` drops the database, re-applies every migration and re-seeds it.

## Demo script

1. **J1:** sign in as `re@`, open the demo project, search and filter the requirements, open one and look at its Criteria, History and Linked tests tabs.
2. **J2:** choose New requirement, add a title, statement and two criteria, save. It opens as a draft with codes `AC-01` and `AC-02`. Edit it: the codes stay, a new version appears in History, and linked test cases (if any) are flagged.
3. **J3:** sign in as `qa@`, create a test case linked to that requirement. Sign out, sign in as `reviewer@`, open Reviews, review the draft: reject without feedback is refused; approve it and the status changes everywhere.
4. Sign in as `qarev@` and open their own draft: the review form is replaced by a message, and the server refuses it too.

### AI journeys (P2)

The demo runs on the mock model, which answers from the requirement's own criteria and takes about 1.5 seconds, unless the Groq variables in `.env.example` are set. A marker in a requirement's statement changes what the mock does: `[[mock:error-500]]` makes every attempt fail, `[[mock:html]]` returns text that looks like markup, `[[mock:timeout]]` never answers.

5. **J-AI-1 (generate drafts):** sign in as `qa@`, open "Password reset", set Number of drafts to 3 and choose Generate test drafts. The job shows as queued, then processing, then completed, and three draft links appear. Open one: it is a draft test case marked as AI-made.
6. **J-AI-2 (human review):** as `qarev@`, open the seeded draft "AI draft 1: reset link behaviour" from the test cases list: it says you wrote this version, and a direct approve is refused with `SELF_REVIEW`. Sign out, sign in as `reviewer@`, open Reviews and approve one of the new drafts.
7. **J-AI-3 (analysis):** as `re@`, open "Login lockout" (version 3) and choose Analyse version. Any criterion that states no number or limit gets a finding, shown as plain text.
8. **J-AI-4 (a failed job):** as `re@`, create a requirement whose statement contains `[[mock:error-500]]` and analyse it. After three attempts (about 10 seconds) the job fails with `PROVIDER_ERROR` and a fixed message. It then appears in "Latest failed jobs" on the Dashboard and in the AI jobs list, which you can filter by status.

## Restart persistence demo (NFR-REL-003)

Committed data lives in the named volume `pgdata`, so it survives restarting the database and the API.

1. Create a requirement in the web app (step 2 above) and note its title.
2. Stop the API (Ctrl+C in its terminal) and restart the database container:

   ```sh
   docker compose restart postgres
   ```

3. Start the API again with `npm run dev:api` and reload the web page. The requirement, its version, criteria and review history are all still there.

`npm run db:down` stops the container and keeps the volume. Deleting the volume (`docker compose down -v`) is the only thing that removes the data.

## Tests

| Command | What it runs |
|---|---|
| `npm run test:shared` | shared package unit tests |
| `npm run test -w @spectrace/api` | API suites against PostgreSQL (needs `TEST_DATABASE_URL`, a database that tests may truncate) |
| `npm run test -w @spectrace/web` | web component tests (no database or API needed) |
| `npm test` | all three |
| `npm run test:cov -w @spectrace/api` | API suites with the coverage gate (80% of lines in services, repositories and the criteria diff) |
| `npm run e2e -w @spectrace/web` | Playwright and axe at 1280 and 375 px (see below) |
| `npm run lint` and `npm run typecheck` | style and types for every package |

The API tests need a separate, empty database that they may truncate. With the Docker database running, create it once:

```sh
docker compose exec postgres createdb -U spectrace spectrace_test
```

then set `TEST_DATABASE_URL` as in `.env.example` (the test run applies the migrations to it itself). The suites include the permission matrix over every real route, the object-level access suite, and the concurrency suite with a lock-holder harness.

### Browser tests (Playwright and axe)

They need a migrated, empty database that they may truncate (for example `spectrace_e2e`) and the API running against it on port 3000 with `AUTH_RATE_LIMIT=1000` and `WEB_ORIGIN=http://localhost:4173`. Do not use your development database: each run truncates and reseeds it.

```sh
npx playwright install chromium   # once, in apps/web
npm run e2e -w @spectrace/web
```

### API reference and latency

- `docs/openapi.json` is generated: `npm run openapi -w @spectrace/api`. A test fails if the committed file is stale.
- `npm run perf -w @spectrace/api` measures p95 latency against a running API with the demo seed loaded (`SEED_DEMO_PASSWORD`, `API_URL` and `PERF_N` are optional).

### Settings added in P1

| Variable | Default | Meaning |
|---|---|---|
| `AUTH_RATE_LIMIT` | 10 | register and login attempts per client IP, per route, per window |
| `AUTH_RATE_LIMIT_TTL_MS` | 60000 | the window |
| `TRUST_PROXY` | false | set true behind a reverse proxy so the client IP is read from `X-Forwarded-For` |
| `COOKIE_SECURE` | false | must be true when `NODE_ENV=production` |

## Rules

- **Never run `prisma db push`.** It skips the hand-written migrations that create the CHECK constraints and integrity triggers. Use `npm run db:deploy`.
- Never commit `.env` or any LLM API key.
- After changing anything in `packages/shared`, run `npm run build:shared` so the API sees it.

## Deploying to Render (free tier)

`render.yaml` describes one web service (the API and the website together) and one Postgres database. Secrets are never in the repository: Render asks for them.

1. Push the branch to GitHub and sign in at <https://render.com> with GitHub.
2. **New > Blueprint**, choose this repository, and approve the plan. Render creates the service `spectrace-ai` and the database `spectrace-db`.
3. When it asks for the secret values, give:
   - `WEB_ORIGIN`: the service address, for example `https://spectrace-ai.onrender.com` (visible on the service page; you can edit it afterwards).
   - `SEED_DEMO_PASSWORD`: a password of your own, 12 characters or more. It becomes the password of every demo account.
   - `LLM_API_KEY`: your Groq key. Leave it empty to run on the mock model.
4. The first start applies the migrations and fills the empty database once with the demo project (`DEMO_SEED=true`). Later starts see existing users and skip it. Each deployment gets different requirement titles and recent dates.
5. Sign in as `owner@spectrace.test` (also `re@`, `qa@`, `reviewer@`, `qarev@`) with your `SEED_DEMO_PASSWORD`.

Notes on the free plan: the service sleeps after 15 minutes without a visit and takes about a minute to wake, so open it a couple of minutes before a demo. The free database is deleted 30 days after creation. Only the invented demo data should be sent to Groq until its data-retention terms have been read (open check O-2).

To run the same start locally: build (`npm run build`), set `NODE_ENV=production`, `COOKIE_SECURE=true`, `WEB_DIST_DIR=apps/web/dist` and the other variables above, then `npm run start:render`.
