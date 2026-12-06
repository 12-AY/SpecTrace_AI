# SpecTrace AI

Requirements and test-case management for software teams: versioned requirements with acceptance criteria, linked test cases, human review of drafts (manual or AI-generated), and impact flags when a requirement changes.

Design documents live in [`docs/`](docs): audit, definitions, permissions, scope and ERD (`docs/PLATFORM_*.md`).

## Layout

| Path | Purpose |
|---|---|
| `apps/api` | NestJS REST API, Prisma schema and migrations |
| `apps/web` | React + Vite front end |
| `packages/shared` | Permission matrix, title-key helper (used by API and web) |
| `docker-compose.yml` | Local PostgreSQL |

## Getting started

```powershell
npm install
Copy-Item .env.example .env      # development-only values
npm run db:up                    # starts PostgreSQL in Docker
npm run build:shared
npm run db:generate
npm run db:deploy                # applies the migrations, including CHECKs and triggers
npm run dev:api
```

## Rules

- **Never run `prisma db push`.** It skips the hand-written migrations that create the CHECK constraints and integrity triggers. Use `npm run db:deploy`.
- Never commit `.env` or any LLM API key.
