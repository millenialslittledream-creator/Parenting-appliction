# Little Dream

A family planning, shop and events site for expecting parents and parents of children under five.

> Preview build. Sign-in has no password, payments are simulated, email and text messages are only recorded in the database, and all guides, schedules, products and listings are made-up sample data. Do not enter real health or child details.

## Layout

| Path | What it is |
|---|---|
| `web/` | Next.js (App Router, TypeScript, Tailwind) |
| `api/` | FastAPI and psycopg. Every route is under `/api` |
| `db/migrations/` | Postgres schema, least-privilege role, sample data. Everything lives in the `parenting` schema |
| `vercel.json` | Deploys `web` and `api` as one project with Vercel Services (beta) |

## Run locally

Requires Node 22+, Python 3.12+ and Docker.

```sh
docker run -d --name ld-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:17-alpine
python -m venv api/.venv
api/.venv/Scripts/pip install -r api/requirements.txt uvicorn pytest httpx   # bin/ instead of Scripts/ on macOS and Linux
```

Apply the files in `db/migrations/` in order, give the `parenting_app` role a password, set the variables from `.env.example` in your shell, then:

```sh
cd api && .venv/Scripts/uvicorn main:app --port 8000
cd web && npm install && npm run dev
```

The web dev server forwards `/api` to port 8000.

## Test

```sh
api/.venv/Scripts/python -m pytest api/tests
cd web && npm run typecheck && npm run build
```

Tests drop and recreate the `parenting` schema in the local container. They refuse to run against Supabase.

## Deploy

1. Apply the migrations to the database, then run `alter role parenting_app with password '...';`
2. Import the repository in Vercel with the repository root as the project root.
3. Set the variables listed in `.env.example`.

## Staff console

Open `/staff`, sign in, and enter `STAFF_CODE`. The first person to do so becomes the owner and can give roles to others.

## Before real users

Real authentication, a payment provider, email and SMS providers, a reviewed content and vaccine schedule, real products with photos, and real verified local listings.
