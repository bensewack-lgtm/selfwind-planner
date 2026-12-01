# Selfwind Planner

Next.js app deployed on Vercel, with email/password accounts stored in Neon Postgres.

## Running locally

### 1. Pull your environment variables from Vercel (one time)

The Neon connection string lives in your Vercel project's environment variables.
The Vercel CLI copies them into a local `.env.local` file, which is git-ignored.

```bash
npx vercel login
```

```bash
npx vercel link
```

Answer the prompts: pick your account, say **yes** to linking an existing project, and choose `selfwind-planner`.

```bash
npx vercel env pull .env.local
```

Open `.env.local` and check that it has a `DATABASE_URL=` line (or `POSTGRES_URL=`).
Run `npx vercel env pull .env.local` again whenever you change variables in Vercel.

### 2. Create the database tables

```bash
npm run db:migrate
```

This creates the `users` table (with `has_paid`) and a `sessions` table. It's safe
to run any number of times. It also runs automatically before every Vercel build,
so production gets the tables on its next deploy.

### 3. Start the dev server

```bash
npm run dev
```

Open http://localhost:3000 and try **Sign up**, **Log out** and **Log in**.

## The planner (v1)

At `/planner`, a student sets up their fixed weekly schedule (classes, work) and
how they like to work, then adds assignments with a due date and an estimate.

- **It builds the week:** `lib/scheduler.ts` places study sessions in free time
  before each deadline: earliest deadline first, spread across days, no session
  shorter than 30 minutes, breaks between sessions, and preferred focus time first.
- **It adapts:** the plan is rebuilt on every visit and after every change. Missed
  sessions get rescheduled, finished work frees up time, and new assignments slot in.
- **It learns:**
  - *Pace:* after 2 finished assignments, it compares the actual hours with the
    estimates and scales future estimates to match.
  - *Focus time:* after 6 sessions marked done or missed, it schedules the time
    of day you actually follow through on first.
- **Plans:** the free plan schedules up to 5 assignments at a time. Accounts with
  `has_paid = true` have no limit.

### Just type it

The box at the top of the planner turns a casual message ("dentist thursday at
3, bio midterm next wednesday 10am, I work tues and thurs 5-9") into events,
assignments and weekly commitments, with a preview to review before saving.

- **With `ANTHROPIC_API_KEY` set** (Vercel env vars and `.env.local`), it uses
  Claude Haiku 5.5 (`lib/ai.ts`), at roughly $0.0007 per message. Each account
  gets 20 AI reads a day on the free plan, 100 on paid.
- **Without a key, past the daily limit, or if the API is unavailable**, it falls
  back to a free built-in parser (`lib/rule-parser.ts`, using chrono-node), which
  handles everyday phrasing but not rambling messages.
- Exams also get a "Study for…" assignment due when the exam starts.
- **Upload a syllabus or photo** (📎 button): a photo or PDF of a syllabus,
  schedule, flyer or whiteboard is read by Claude Haiku (`readUpload` in
  `lib/ai.ts`). Upcoming dates become events/assignments in the same preview;
  past dates, weekly classes already in the routine, and anything already on the
  calendar are skipped. Photos are shrunk in the browser; uploads are capped at
  4 MB (`next.config.ts`) and count toward the daily AI limit. Needs the API key.
- Cancellations work too: "no bio lecture tomorrow" cancels that one day of the
  class (it stays in the routine), and "dentist got cancelled" deletes the event.
  The name is matched against the student's routine and upcoming events.

Clicking anything on the calendar opens its details and notes, with **Delete
event**, **Delete assignment**, or, for a class, **Cancel this day only** /
**Restore** (`commitment_skips` table; the freed time goes to study sessions).

The manual "Add it yourself" form has two modes: **Event** (placed exactly at
the date and time given) and **Assignment** (Selfwind schedules work sessions
before the deadline, shown on the calendar as a red "Due" marker).

### Class colours, focus timer, progress

- **Class colours** (`lib/colors.ts`): each class gets a colour by subject
  (CHEM 110 Lecture and Chem lab are both CHEM). Assignments, sessions and
  deadlines take their class's colour from the course name in their title.
  Change a class's colour in Routine & preferences, or an assignment's class in
  its click window.
- **Focus timer** (`components/FocusTimer.tsx`): "Start focus" on a study
  session opens a timer bar that survives refreshes. Finishing logs a done
  session at the real time for the real minutes, which feeds pace and
  focus-time learning.
- **Progress page** (`/progress`, `lib/progress.ts`): hours studied (7 days vs
  the 7 before), share of sessions finished, streak, assignments finished, a
  14-day hours chart, follow-through by time of day, and time per class.

### Payments (Stripe)

Premium is a $15/month Stripe subscription.

- **Upgrade** (`app/actions/billing.ts`) sends the user to Stripe Checkout; card
  details are only ever entered on Stripe.
- **Webhook** (`app/api/stripe/webhook/route.ts`) keeps `users.has_paid` in step
  with the subscription: active / trialing / past_due = Premium; canceled,
  unpaid etc. = Free. Accounts given Premium by hand (no Stripe subscription)
  are never touched.
- **/premium/success** also checks the session with Stripe so access is instant.
- **Manage subscription** (account page) opens Stripe's billing portal.

Environment variables (Vercel and `.env.local`):

| Name | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | `sk_test_…` while testing, `sk_live_…` when you go live |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the webhook endpoint |
| `STRIPE_PRICE_ID` | optional `price_…`; without it a $15/month price is created inline |
| `SITE_URL` | optional, e.g. `https://selfwind-planner.app`, for Stripe's return links |

Webhook endpoint: `https://selfwind-planner.app/api/stripe/webhook`, events
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`.
Checkout stays switched off until `STRIPE_SECRET_KEY` is set.

### Demo data

```bash
npm run seed:demo
```

This fills `demo@demo.com` with a realistic student week (classes, a job,
assignments and two weeks of history) relative to today. It replaces that
account's planner data but leaves the login alone. Re-run it before presenting.
Pass another email to seed a different account: `npm run seed:demo -- me@school.edu`.

## How auth works

- `users`: `id`, `email` (unique, stored lowercase), `password_hash`, `has_paid` (default `false`), `created_at`.
- Passwords are hashed with scrypt (Node's built-in crypto) with a unique random salt per user.
- Logging in creates a row in `sessions` and sets an httpOnly cookie that lasts 30 days.
  The database stores only a SHA-256 of the cookie token. Logging out deletes the row and the cookie.
- No email verification.

Code: `lib/db.ts`, `lib/password.ts`, `lib/session.ts`, `app/actions/auth.ts`, `scripts/migrate.mjs`.
