# Implementation status

Last updated: 2026-11-26 (Phase 2, Phase 3 part 1, Phase 4 app screens). Update this file in the same PR that changes an area.

Legend: ✅ implemented and tested · 🟨 shell in place, feature pending · ⬜ not started

## Phase 2: application foundation

| Area | State | Notes |
| --- | --- | --- |
| Monorepo (pnpm, Turborepo, TypeScript, Vite, Vitest), CI | ✅ | `.github/workflows/ci.yml` |
| Brand configuration from the Mr. Cow website | ✅ | Palette, fonts, logo, two themes; contrast test |
| Shared design system (`@mrcow/ui`) | ✅ | Buttons, forms, cards, tables, modal, toasts, states, shells, icons, bar chart |
| Shared API types and client | ✅ | Generated from TOGIVA Core OpenAPI `1.0.0-alpha.1` |
| Authentication integration (Supabase Auth) | ✅ | Sign-in, sign-up (customers), password reset, sign-out, session refresh; dev-token sign-in for local work |
| Role-based navigation | ✅ | From `/v1/me` permissions; per-store in the franchise portal |
| Customer PWA shell | ✅ | Tabs, welcome/sign-in, membership card, account; manifest, icons, offline shell |
| Franchise portal shell | ✅ | Store switcher, permission-gated navigation, live store overview |
| Corporate console shell | ✅ | Permission-gated navigation, live locations list |

## Later phases (app side)

| Area | State | Phase |
| --- | --- | --- |
| Joining the membership (TOGIVA enrollment: name, usual store) | ✅ | 3 |
| Marketing/notification consents at sign-up | ⬜ | 3 (needs Mr. Cow consent/policy text and versions) |
| Four-digit code screen (live TOGIVA service) | ✅ | 3: issue for a chosen store, digits shown once with countdown, cancel, live status (cashier has it, purchase pending, recorded, under review, voided) |
| Store finder | ✅ | 3: live participating stores, search, directions, call, "my store" |
| Points, level progress, next reward (Home), activity | ✅ | 4: live TOGIVA loyalty routes; says plainly when the program isn't live |
| Rewards & Deals tab: rewards (points) and deals (free, incl. sign-up gift) with eligibility, "Add to order" (one reward + one deal), remove; order shown on Home and under the four-digit code | ✅ | 4: the order rides on the four-digit code; the 16-character reward token is retired |
| Offers and campaigns | 🟨 | 6 |
| Franchise: identify customer (four-digit code), apply the held reward and deal, link the POS order | ✅ | 4: replaces "Verify rewards" |
| Franchise: Loyalty screen: find a member by membership number (balance, history at this store), request missing points from a receipt (corporate approves), store rewards activity for managers | ✅ | 4 |
| Franchise: team, performance, support | 🟨 | 5 |
| Corporate: loyalty program settings (publishes a new version), point-correction approvals, reward menu, deals and sign-up gift | ✅ | 4 |
| Corporate: reporting, regions, franchisees, customers, campaigns, staff, audit | 🟨 | 6 |
| POS screens (both staff apps) | 🟨 | 7 |
| Deployment (Vercel projects per app) | ⬜ | `vercel.json` is ready; projects not created |

## Tests (2026-11-30)

`pnpm test`: **72 passed, 0 failed**.

| Package | Tests |
| --- | --- |
| `packages/brand-config` | 5 |
| `packages/shared-types` | 2 |
| `packages/api-client` | 7 |
| `packages/auth` | 19 |
| `packages/ui` | 7 |
| `apps/customer-pwa` | 16 |
| `apps/franchise-portal` | 9 |
| `apps/corporate-console` | 7 |

Also verified by hand: all three apps running against a local TOGIVA Core with its development fixtures. Dev-token sign-in, `/v1/me`, CORS, organization lookup, store overview and the locations list all worked; the cashier was correctly refused by the corporate console. Phase 3 part 1 was checked the same way: a brand-new user joined, saw the stores, got a code, and the screen switched to "the cashier has your code" when a real cashier lookup reserved it. Phase 4 was checked end to end: a new member joined, got a code, a cashier associated an order, the POS sale ($32.50) arrived, the member's Home showed 32 points and level progress, they redeemed a 25-point reward, and the cashier checked and completed the token in the franchise portal. The ledger read `earn 32, redeem -25`.

## Inputs still needed

- Supabase Auth project URL and anon key per environment.
- The Mr. Cow organization slug once it is onboarded in TOGIVA Core.
- Consent and privacy policy text and versions for registration.
- Hosting decision for the three apps (Vercel configs included).
