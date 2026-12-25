# EsportBettingBot Onboarding Worker

Cloudflare Worker that runs the full 3-page bot onboarding flow:
**Page 1** (owner info + bot name) → **Page 2** (Twitch OAuth) → **Page 3** (config + wiki approval)
→ dual Supabase write → Resend confirmation email.

## Quick Start

```bash
cd cloudflare-worker-onboarding
npm install

cp .dev.vars.example .dev.vars
# fill in all values in .dev.vars

npm run dev          # http://localhost:8787
npx wrangler deploy  # production
```

## Database Setup

Paste these two files into each Supabase project's SQL editor:

| File                                      | Run in                                |
| ----------------------------------------- | ------------------------------------- |
| `migrations/001_pwa_database.sql`         | PWA project (user accounts + wallets) |
| `migrations/002_hosted_bots_database.sql` | Hosted Bots project (bot configs)     |

Or try `npm run db:setup` (requires `.dev.vars` filled).

## Secrets (production)

```bash
npx wrangler secret put SUPABASE_PWA_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_HOSTED_SERVICE_ROLE_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put HMAC_SECRET
npx wrangler secret put TWITCH_CLIENT_ID
npx wrangler secret put TWITCH_CLIENT_SECRET
```

Public vars (`SUPABASE_PWA_URL`, etc.) live in `wrangler.toml` under `[vars]`.

## Twitch App Setup (Twitch Developer Console)

1. Create app → OAuth Redirect URL: `https://your-worker.your-subdomain.workers.dev/auth/twitch/callback`
2. Copy Client ID / Secret into secrets above.
3. Requested scopes (already in code): `user:read:email`, `channel:read:subscriptions`, `chat:read`, `chat:edit`.

## Flow Summary

1. `GET /` — Page 1 form → `POST /api/step1` (validates, creates `onboarding_sessions` row, sets HMAC-signed cookie)
2. `GET /page2` — Page 2 form → `POST /api/step2` (validates channel + requires Twitch link)
   - `GET /auth/twitch` → Twitch OAuth → `GET /auth/twitch/callback` (stores tokens in session)
3. `GET /page3` — Page 3 form → `POST /api/complete`:
   - Upserts `hosted_users` in PWA DB
   - Creates `wallets` + 1000 EBC welcome bonus + ledger entry
   - Upserts `hosted_bot_configs` in Hosted Bots DB
   - Deletes session, sends Resend email, shows success page

## Security Notes

- Session cookie is HMAC-signed (`ob_sid=<uuid>.<sha256>`) — users can't forge or swap sessions.
- All DB writes use the **service role key** server-side only; never expose it to the browser.
- Twitch tokens are stored in the session payload (and DB). For production, encrypt them at rest (e.g., with `HMAC_SECRET` derived AES-GCM key) — left as plain text here for clarity.
- Rate limiting: add Cloudflare WAF rules or a Turnstile widget on Page 1 for production.
