# Progress

## 2026-12-14 - Preview build of all features
**Status**: Built and checked locally. Not yet live (see Next steps).
**What was done**: FastAPI backend and Next.js site for family accounts and partner sharing, guides, to-dos, vaccine and milestone records, shop, checkout and orders, invitations and RSVP, staff console, purchasing, and a local directory. 39 backend tests pass; type check and build are clean; main flows checked in a browser at desktop and phone width.
**Files changed**: `api/`, `db/migrations/`, `web/`, `vercel.json`, `README.md`, `.env.example`
**Next steps**:
1. Supabase has `001_schema.sql` and `003_sample_data.sql` applied. Still to run: `002_app_role.sql` plus a password for `parenting_app`.
2. Deploy on Vercel and set `DATABASE_URL`, `PASSWORDLESS_LOGIN`, `STAFF_CODE`.
3. Before real users: real authentication, payment, email and SMS providers, reviewed content and vaccine schedule, real products, photos and listings.
