# Progress

## 2026-12-14 - Preview build of all features
**Status**: Completed
**What was done**: FastAPI backend and Next.js site for family accounts and partner sharing, guides, to-dos, vaccine and milestone records, shop, checkout and orders, invitations and RSVP, staff console, purchasing, and a local directory. 39 backend tests pass; type check and build are clean; main flows checked in a browser at desktop and phone width.
**Files changed**: `api/`, `db/migrations/`, `web/`, `vercel.json`, `README.md`, `.env.example`
**Next steps**: see below.

## 2026-12-14 - Deployed to GitHub and Vercel
**Status**: Live at https://little-dream-two.vercel.app, not yet connected to the database.
**What was done**: Pushed to GitHub, created the Vercel project `little-dream` (auto-deploys from `main`), set `PASSWORDLESS_LOGIN=on`. Fixed `/plan` returning 404 because the `Plan/` ignore rule also matched `web/app/plan`. All routes and `/api/health` return 200; data endpoints return 503 until `DATABASE_URL` is set.
**Files changed**: `.gitignore`, `web/app/plan/page.tsx`, `api/.python-version`
**Also tested locally**: partner invite, shared to-dos, sharing and hiding a record, unlinking, wishlist, and the custom design flow (quote, proof, changes, approval, test payment, publish). All passed; two wording slips fixed.
**Next steps**:
1. Run `db/migrations/002_app_role.sql` in Supabase and set a password for `parenting_app`.
2. In Vercel set `DATABASE_URL`, `STAFF_CODE`, `CRON_SECRET`, then redeploy.
3. Test sign-up, checkout, invitations and the staff console on the live site.
4. Before real users: real authentication, payment, email and SMS providers, reviewed content and vaccine schedule, real products, photos and listings.
