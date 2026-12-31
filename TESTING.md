# Elite Capital Engine — operator testing

Manual checks that Agents cannot complete alone (tenant isolation, dashboards, live keys).

## Prerequisites

- Local or preview deploy with `.env.local` filled (see `.env.example`)
- Two Supabase Auth users (A and B)
- `NEXT_PUBLIC_INVITE_CODE` set for signup gate
- Sandbox Plaid + Stripe **test** keys (not live)

## Week 1 isolation checklist

1. Sign up / log in as **User A** with a valid invite code.
2. Complete Day Zero (or seed a profile), link a sandbox bank, sync.
3. Confirm A sees only A’s accounts / transactions in the UI.
4. In Supabase SQL, as service role or via RLS-as-A session: `select count(*) from transactions where user_id = '<B>'` must be empty when querying as A (anon key + A JWT).
5. Log in as **User B**. Confirm A’s rows are invisible in UI.
6. Call classifier / dashboard as B — must not return A’s `transaction` rows.
7. `POST /api/plaid/webhook` with a forged / missing `Plaid-Verification` JWT → **401**.
8. Signup without invite (or wrong invite) → fails.

## Billing (test mode)

1. Paywall → Start 7-day trial → Stripe Checkout (test card).
2. Webhook `checkout.session.completed` / subscription events → `subscription_status` is `trialing` or `active`.
3. Dashboard unlocks; **Manage billing** opens Customer Portal.
4. Settings → Legal → Download my data (JSON) succeeds.
5. Do **not** run Delete my account on a shared prod tenant unless intentional.

## Plaid

1. Header **Connect Bank / Card** → standard Link (`Transactions`).
2. Balance Sheet **Connect Brokerage** → investment Link (`Investments` + `Transactions`).
3. Sync → investments upsert when the institution supports the product (else silently skipped).
4. Apply migration `20261125000000_plaid_webhook_receipts.sql` so webhook idempotency is durable across cold starts.

## Cron

```bash
curl -X POST "$NEXT_PUBLIC_APP_URL/api/cron/nightly" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Expect JSON success. If the response is HTML, Vercel Deployment Protection / Auth is blocking the route — disable for that path or use a bypass.

## Unit tests (CI)

```bash
npm test
```

Pure libs only (tax brackets, intent, category buckets, savings leak, classify, rate limit). No network.

## Operator Lab

1. Set `ADMIN_EMAILS` to your login email and `ENABLE_LAB=true` (local + Vercel).
2. Reload dashboard → **Lab** link appears → `/lab`.
3. Investment Engine: apply `20261216000001_god_mode_lab.sql`, `20261229220000_god_mode_accounts_and_options_shadow.sql`, `20261230210000_investment_engine_policies.sql`, and `20261231000000_investment_engine_statement_performance.sql`. `/lab/god-mode` is titled Investment Engine. Checking/cards/loans default to Ignore. Unmapped investment accounts prompt review on Lab and Command Center. Map Accounts stays collapsed after selection. Drop a Fidelity PDF on the page-level box. Combined brokerage statements must keep only the mapped long-term account, not the cash TOD or RSUs. Confirm funds plus the statement summary. 401(k) match, personal return, and market-value change come from the NetBenefits statement. Long-term deposits, cost basis, and unrealized gain come from the brokerage statement. Paystubs supply employee deferrals only. If extract fails, the confirm form still opens for manual rows. Re-upload statements after this migration so older confirms pick up the summary. No invented mix. No broker execution.
4. MFA: enable TOTP in Supabase Auth, then `/lab/security` enroll + verify.
5. Optional `ENFORCE_MFA_FOR_LAB=true` → Lab APIs return 403 until AAL2.
6. Household: apply `20261126000000_households.sql`, then create/join under `/lab/household`.
7. RAG: `ENABLE_RAG_TAX=true`, ask a question under `/lab/rag-tax`.
8. **Playground:** apply `20261229220000_god_mode_accounts_and_options_shadow.sql` → `/lab/playground` shows the 90-day options shadow desk, glossary, weekly learning score, and No-Go verdict. Scan previous session uses DoltHub EOD. No live broker. Paper PnL must not be required for the score.
9. Before public invites / Stripe live: `ENABLE_LAB=false` (fail-closed).

## Dashboard polish smoke

1. Apply `20261211000000_user_category_override.sql` and `20261229000000_classification_rules_and_splits.sql` in Supabase.
2. Ledger / Category Burn → Edit → pick Housing, Utilities, Daycare, etc. Check **Always treat this way** so the next SRP / Zelle row inherits the rule.
3. Subscription / leak scan should not list utilities (SRP) or auto loans (Bridgecrest).
4. Savings ratio card shows a “For you” interpretation under the numbers.
5. Survival Floor should drop shopping/merchandise (e.g. Creed) and loan-as-offense rows; excluded one-offs stay out.
6. Survival Floor **What's inside** groups Zelle rent as one merchant and shows monthly share; Category Burn uses the expanded spend categories.
7. Survival Floor: same-merchant refunds net out; insurer charges skip when an insurance sinking pad exists; uncertain charge↔credit pairs show **Confirm these matches?**
8. Dashboard: **Intent labels (Axis 2)** legend visible; Category Burn + Survival Floor each have **Export CSV**.
9. Wealth Quota + Tax Break-Even: apply `20261216000002_wealth_quota_ytd_match.sql`, `20261216000003_prior_year_federal_tax.sql`, `20261216000004_city_zip_local_tax.sql`, and `20261220000000_local_withholding_and_prior_agi.sql`; verify Settings saves Institution YTD, City/ZIP, Prior-year fed tax + AGI, and dashboard renders IRS 401(k) cap + Tax Break-Even card.

## Still operator-owned (not Agent)

- Plaid **Production** cutover (`PLAID_ENV=production` + dashboard webhook URL)
- Stripe **live** keys / live Price / live webhook
- Counsel review of Privacy / Terms
- Real dogfooding with personal banks
- Apply household (+ prior) SQL migrations in Supabase
- Apply `20261211000000_user_category_override.sql`
