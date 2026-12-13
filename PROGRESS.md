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
**Next steps**: see below.

## 2026-12-14 - Connected to the database and tested live
**Status**: Completed
**What was done**: Database login, `DATABASE_URL`, `STAFF_CODE` and `CRON_SECRET` are set (helper: `scripts/finish-setup.ps1`; running it again replaces all three secrets). 23 live API checks passed: public pages, sign-up, child profile, partner sharing, wishlist, checkout with a test payment, invitations and RSVP, paid design, and staff access refused to strangers. The live database now holds made-up test records (`qa.*@example.test`).
**Files changed**: `scripts/finish-setup.ps1`
**Next steps**:
1. Owner signs in at `/staff` and enters the staff code (the first person to do so becomes owner), then check the staff console on the live site.
2. Remove the test records when no longer wanted.
3. Before real users: real authentication, payment, email and SMS providers, reviewed content and vaccine schedule, real products, photos and listings.
