# StockSense: privacy, legal, accessibility and performance notes

For the FYP report. Written December 2026 against the `phase-2` branch. Each point says what the code does now, so it can be checked.

## 1. Scope: which checklist items apply

StockSense is an internal business system. Only staff and the retailers the brand supplies can sign in. Nobody buys from it, and it has no public marketing site. That decides most of the usual website checklist.

| # | Item | Applies? | What was done |
|---|---|---|---|
| 1 | Privacy policy | Yes | `/privacy` page, linked from sign-in (web and Android) and Settings > Privacy and data |
| 2 | Terms and conditions | Yes | `/terms` page, linked in the same places |
| 3, 4 | Cookie policy, cookie consent | No | The only cookie is the httpOnly sign-in (refresh token) cookie, which is strictly necessary. No tracking cookies, so no banner. The privacy policy says so. |
| 5 | Refund policy | No | That is for consumers. Returns and refunds are handled in the app itself (returns, credit notes). |
| 6 | Form consent | No | Accounts are created by an admin for work. The Terms say that signing in means accepting them. |
| 7 | Only necessary data | Yes | See section 2 |
| 8 | Analytics tracking | No | There is none. |
| 9 | Third-party embeds | Yes, fixed | The web app loaded Google Fonts, which sends every visitor's IP address to Google. Fonts are now bundled with the app (`@fontsource`), so a page load contacts no third party. |
| 10–14 | Accessibility, alt text, contrast, keyboard forms, button labels | Yes | See section 5 |
| 15–17 | Reviews, claims, business details | No | No public marketing site |
| 18 | Image copyright | Only if photos are added | Products have an optional `imageUrl`. Use the brand's own photos, not pictures from the web. |
| 19 | Local law | Yes | See section 3 |
| 20 | Other legal risks | Yes | See section 4 |

## 2. Data minimisation

**What is stored, by whom it is used and why** is listed in the privacy policy (`web/src/pages/Legal.jsx`), written from the Mongoose models.

**What is deliberately not stored**

- Shop sales record no customer name, phone or CNIC. Walk-in customers stay anonymous.
- No card numbers. Digital payments keep only the wallet or bank reference that staff type in.
- No location tracking of staff or drivers. A delivery keeps the driver's name, phone and plate, which the retailer needs.
- Passwords are kept only as bcrypt hashes. Refresh tokens are kept only as hashes.
- The audit log had an `ip` field that nothing ever wrote. It was removed from the schema, so the system does not even declare personal data it does not collect.

**How long records are kept** (`backend/src/config/env.js`, change in `backend/.env`)

| Record | Kept for | How it is enforced |
|---|---|---|
| Sales, payments, receipts, returns, stock ledger | 6 years | Business records. Income Tax Ordinance 2001 (s.174) asks businesses to keep records for 6 years. |
| Audit log (changes to those records) | 6 years (`AUDIT_RETENTION_DAYS=2190`) | `expiresAt` on every row plus a MongoDB TTL index. MongoDB deletes expired rows by itself, so the append-only rule (no app code can update or delete audit rows) still holds. |
| Sign-in rows in the audit log (`auth.*`) | 1 year (`AUDIT_SECURITY_RETENTION_DAYS=365`) | Same TTL index, shorter date |
| AI assistant chats and the assistant log | 180 days after the last message (`CHAT_RETENTION_DAYS=180`) | TTL on `chat_messages` and `chat_sessions`. A chat that is still in use has its date pushed forward. |
| Sign-in sessions | 7 days (`REFRESH_TOKEN_TTL_DAYS`) | TTL on `sessions` |

Audit rows written before this change had no `expiresAt`. `npm run db:setup` (also run by the seed and the tests) gives them one, counted from their own `createdAt`. The periods are also served at `GET /api/v1/legal/retention`, so the privacy page and the Settings tab always show the real values. Tests: `backend/tests/performance-retention.test.js`.

## 3. Local law (Pakistan)

- **Prevention of Electronic Crimes Act 2016 (PECA).** Sections 3 to 5 make unauthorised access to an information system or data, unauthorised copying or transmission of data, and interference with a system or data offences. StockSense supports this on its side with permission checks on every API route, scoped data (a shop sees its own shop, a retailer only its own account), account lockout after 5 wrong passwords, and an audit log of every change. The Terms of use tell users that getting around permissions is an offence under PECA.
- **Personal Data Protection Bill.** Pakistan's data protection bill has been drafted and revised several times but was still not law in late 2026. StockSense already follows its main ideas: a clear purpose, collecting only what is needed, set retention periods, security safeguards, and access and correction through the admin. Say in the report that the system is ready for the Act, not that it complies with a law that does not exist yet.
- **Tax record keeping.** Income Tax Ordinance 2001, s.174: records are kept for 6 years. This is why sales and payments are never deleted and the audit log is kept as long.
- **Payments.** The demo uses a mock provider. A live JazzCash or Easypaisa integration would come under the provider's merchant agreement and State Bank of Pakistan rules. That is outside the FYP scope.

## 4. Other legal risks

- **Kaggle dataset licence.** The forecast is trained on Kaggle's *Store Item Demand Forecasting Challenge* data. Competition data comes under that competition's Rules tab, not an open licence. Kaggle competition rules usually allow non-commercial use for academic research and education but forbid redistributing the data. Two things to check before submission:
  1. `ml/stocksense_ml/data.py` downloads `train.csv` from two GitHub mirrors, not from Kaggle. Cite Kaggle as the source in the report and state that the rules were accepted on Kaggle.
  2. No competition data is committed. `ml/artifacts/history.csv.gz` (the shops' recent sales, derived from `train.csv`) is in `.gitignore`: `train.py` writes it locally and the AI service rebuilds it on first start if it is missing. Older commits on GitHub still contain an earlier copy of this file; making the repository private, or rewriting history, would remove it from view. Only summary accuracy numbers are in git.
- **Demo data.** Every person, phone number, retailer and sale in `backend/seed/seed.js` is made up. Both legal pages say so.
- **AI answers.** The assistant only reads data and checks its numbers against the data (grounding check). The Terms say forecasts and answers are estimates. This limits the risk of someone acting on a wrong answer.
- **AI model licence.** Qwen 2.5 **3B** is not Apache 2.0 like most Qwen 2.5 sizes. It is under the *Qwen Research License*, which allows non-commercial use (research and evaluation) only and asks for a licence from Alibaba Cloud for commercial use. An FYP is fine. Say this in the report, and note that a business running StockSense for real would need to switch to an Apache 2.0 size (for example Qwen 2.5 1.5B or 7B) or get a commercial licence. The model name is a setting in the AI service, so this is a configuration change.
- **Other licences.** The main libraries (React, Express, Mongoose, Three.js, Expo, FastAPI, scikit-learn) use permissive licences (MIT, BSD, Apache 2.0). The bundled fonts use the SIL Open Font License, which allows bundling them.

## 5. Accessibility (WCAG 2.2 AA)

**Contrast**, measured for every text colour on every surface (`bg`, `card`, `raised`, `sunk`) in both day and night:

| Change | Before | After |
|---|---|---|
| Day `muted` | 4.45:1 on `sunk` | 4.8:1 or more everywhere (`#6A6155`) |
| Day `pos` (green) | 4.15:1 on `sunk` | 5.1:1 or more (`#276B3B`) |
| Night `muted` | 4.35:1 on `raised` | 5.1:1 or more (`#9A9388`) |
| Form control edges | 1.4:1 | 3:1 (new `--line-ctl`, WCAG 1.4.11) |
| Night danger button text | 2.6:1 (white on light red) | 7:1 (dark text) |
| Placeholder text | Browser default grey | `muted` colour, full opacity |
| Read notifications | Faded to 60% opacity | Full contrast, outline instead of fill |

The same tokens are used in the Android app (`mobile/src/theme.js`).

**Keyboard and screen readers (web)**

- "Skip to content" link. Table rows that open a detail panel keep a visible focus ring (they used `all: unset`, which removed it).
- Tabs follow the ARIA pattern: Tab reaches the selected tab, and the arrow keys plus Home and End move between tabs.
- Drawers keep Tab inside while open, close on Esc, and return focus to where it was.
- A field's hint or error is linked to its input with `aria-describedby`. The sign-in error is linked to both inputs.
- Icon-only buttons (close, pager, bell, thumbs) already had labels. Unread alerts now say "Unread" to screen readers.

**Android**: alert rows are single buttons with a full spoken label ("Unread. Warning: Denim Jacket M / Black. 3 left at Gulberg shop"). The receipt QR code has a label. Input borders meet 3:1.

**Alt text**: product photos use `alt=""` in the list, because the name is right next to them, and the product name in the detail panel. Charts, the shelf, the map and the 3D truck already had text labels.

## 6. Performance

| Item | Change |
|---|---|
| N+1 queries | The low-stock check ran 4 queries for every (variant, location) pair. The hourly scan passes hundreds of pairs, which meant over a thousand round trips. It now loads everything in 4 queries and resolves alerts with one `updateMany`. A test checks the number of queries. |
| Dashboard | The ten independent queries behind the dashboard cards ran one after another. They now run in parallel (`Promise.all`). In-memory lookups use maps instead of `find` inside loops. |
| Indexes | Added for the fields that are filtered and sorted: products (status, launch date, name; category), sales (status + date; shop + status + date; "my sales"; payment status; overdue balances), payments and receipts (by shop and retailer, newest first), transfers, deliveries, notifications (role + open + newest; dedupe key) and audit (entity). `db:setup` builds them. |
| Caching | Only reference data: active locations (60 s) and categories (5 min) on the server, cleared on any write. The web client reuses them for 5 minutes. Stock levels, sales, payments and balances are never cached. |
| Lazy loading | Every page except sign-in and the dashboard is its own chunk, so the main bundle fell from 552 kB to 398 kB. Three.js (the 3D truck, about 140 kB gzipped) downloads only when a tracker comes near the screen. Product photos use `loading="lazy"`. |
| Optimistic UI | Only for marking alerts read (web and Android), with rollback if the server refuses. Sales, payments, returns and stock changes always wait for the server, because showing a sale that then fails would be worse than a short wait. |
