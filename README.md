# The Book Scout Marketplace

A used-book marketplace where anyone can register as a seller, upload a book
with a photo, and sell it from the shelf. Listings go live the moment they're
posted. On every seller sale the platform owner **automatically keeps 10%**
via Stripe Connect; the seller receives 90%. The owner's own books ("house
listings") sell 100% to him through his existing Stripe Payment Links.

Buyers check out first; then the seller contacts the buyer by email to
arrange shipping — no shipping is calculated or collected by the platform.

## The owner's hard rule

**No pornography or adult material, ever.** Enforced three ways:

1. Sellers must agree to the rule at upload (checkbox with the policy text).
2. An automatic content screen checks every title and description against an
   adult-term blocklist before the listing can go live. Violations are
   rejected with a plain message and the attempt is logged for the owner.
3. Every listing has a **Report** button; reports land in the owner's admin
   queue, where he can dismiss them or remove the listing.

## What's inside

- **Public shelf** — all live listings, search by title/author, filter by genre.
- **Seller accounts** — register/login (bcrypt-hashed passwords), a dashboard
  with my listings, my sales (with buyer contact emails), and earnings.
- **Sell a book** — photo upload, honest condition notes, and the 10%/90%
  split shown before and at posting.
- **Checkout** — Stripe Connect *destination charges* with a 10%
  `application_fee_amount`. A seller's Buy button only activates once their
  Connect Express account is payout-ready.
- **Demo mode** — with no Stripe keys configured, checkout is simulated and
  clearly labeled, but orders and the 10%/90% split are recorded in the
  ledger exactly as they would be live. Good for testing the whole flow.
- **Owner admin** (`/admin`) — sales ledger with platform-fee totals, all
  listings with a remove action, open reports (dismiss / remove listing),
  and the log of listings stopped by the content screen.
- **House listings** — the owner's six books, seeded automatically on first
  boot, each with its real cover photo and its own Stripe Payment Link.

Stack: Node.js (≥ 22.5) + Express, SQLite via Node's built-in `node:sqlite`
(no native modules to build), server-rendered pages, no build step.

## Run it locally

```bash
npm install
cp .env.example .env   # optional in demo mode
npm start              # serves on http://localhost:3000 (or $PORT)
```

Open <http://localhost:3000>. The six house books are already on the shelf.
Register a seller account, post a book, buy it (demo mode), and check the
seller dashboard and `/admin` to see the split recorded.

**Demo admin password:** if `ADMIN_PASSWORD` is not set, the admin area at
`/admin/login` uses the demo password `admin123`. **Set a real
`ADMIN_PASSWORD` before deploying — this default is only for local testing.**

## Environment variables

| Variable | What it does |
| --- | --- |
| `PORT` | Port to listen on. Your host sets this automatically. Default `3000`. |
| `BASE_URL` | Public URL of the deployed app (e.g. `https://book-scout-marketplace.onrender.com`). Used for Stripe Connect return links. |
| `SESSION_SECRET` | Long random string used to sign login sessions. Required in production. |
| `ADMIN_PASSWORD` | Password for the owner admin area. Required in production (demo default above otherwise). |
| `STRIPE_SECRET_KEY` | Your Stripe **restricted** secret key. Leave blank for demo mode. |
| `STRIPE_PUBLISHABLE_KEY` | Your Stripe publishable key (`pk_live_…`). Leave blank for demo mode. |

## Going live with real money (Stripe Connect)

Money flow, once keys are set: a buyer pays on Stripe Checkout → Stripe
sends 90% to the seller's connected account and the 10% application fee to
the owner's account, automatically. The marketplace never holds the money.

1. **Turn on Stripe Connect** in your Stripe Dashboard:
   *Settings → Connect → Get started*, complete the platform profile, and
   enable **Express** accounts. (Buyers and sellers never see the owner's
   personal details beyond what Stripe requires.)
2. **Create a restricted API key**: *Developers → API keys → Create
   restricted key*, with these permissions:
   - Checkout → Sessions: **Write**
   - Connect → Accounts: **Write**
   - Connect → Account Links: **Write**
   Copy the restricted key (`rk_live_…`) as `STRIPE_SECRET_KEY`, and your
   standard publishable key (`pk_live_…`) as `STRIPE_PUBLISHABLE_KEY`.
3. Set the keys (and the other variables below) on your host, then redeploy.
   The demo banner disappears and Buy buttons run through real Stripe
   checkout. Sellers onboard from their dashboard ("Set up payouts with
   Stripe") and their Buy buttons activate once Stripe marks them
   payout-ready.

## Deploy on Render (free tier)

1. **Put the code on GitHub.** Create a free GitHub account if needed, make a
   new repository (e.g. `book-scout-marketplace`), and push this folder to
   it. (`.env` is git-ignored — never commit it.)
2. **Create the service.** At [render.com](https://render.com) sign up, then
   *New → Web Service*, connect the GitHub repo, and set:
   - Runtime: **Node**
   - Build command: `npm install`
   - Start command: `npm start`
   - Plan: **Free**
   - If Render picks an older Node, add an environment variable
     `NODE_VERSION` = `22` (the app needs Node ≥ 22.5).
3. **Set environment variables** (Render dashboard → your service →
   *Environment*): `ADMIN_PASSWORD` (your own strong password),
   `SESSION_SECRET` (a long random string), `BASE_URL` (your Render URL,
   e.g. `https://book-scout-marketplace.onrender.com`), and — when you're
   ready for real money — `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`
   from the Stripe steps above. Redeploy after setting them.
4. **Open your URL.** Your six books are on the shelf. Log into `/admin`
   with your `ADMIN_PASSWORD` to confirm the ledger and report queue work.

### Honest limits of the free tier

- Render's free services **sleep after ~15 minutes idle** and take up to a
  minute to wake on the next visit.
- The free filesystem is **temporary**: the SQLite database and uploaded
  photos reset when the service redeploys or restarts. That's fine for
  launching and testing; when real sellers arrive, attach a **Render
  persistent disk** (paid, ~$0.25/GB/month) mounted at the project folder, or
  ask for the database to be moved to a hosted Postgres. Nothing else about
  the app changes.
- Order confirmation is verified on the Stripe success redirect. Before
  taking heavy volume, add a Stripe webhook endpoint as a backstop (the
  order/seller/fee records are already structured for it).

## Project layout

```
server.js            routes, auth, checkout, admin
lib/db.js            SQLite schema + the six seeded house books
lib/screen.js        adult-content blocklist screen
lib/stripe.js        Stripe Connect: onboarding links, destination charges
lib/views.js         server-rendered pages (storefront design)
public/css/          stylesheet
public/uploads/      listing photos (house covers + seller uploads)
data/                marketplace.db (created on first boot)
```
