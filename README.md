# CET Web

MCQ testing platform for schools and colleges. Each college is a separate tenant.
Built so far: colleges, logins, classes, staff, student upload (Phase 1), the question bank (Phase 2),
tests and the exam screen (Phase 3), results and reports (Phase 4), Word/PDF import and AI drafting (Phase 5),
and hosting, backups, monitoring, consent and the load test (Phase 6).

**To put it on a server, follow [LAUNCH.md](LAUNCH.md).**

## Start

You need Node 22 and Docker Desktop (running).

    npm install
    copy .env.example .env      then replace each value in .env
    npm run db:up
    npm run db:migrate
    npm run db:seed
    npm run dev

Open http://localhost:3100/login

## Demo sign-in (local only)

The password for all of them is `DEMO_PASSWORD` in `scripts/seed.ts`.

| Who | Page | College code | Login ID |
|---|---|---|---|
| Platform admin | /platform/login | | owner |
| College admin | /login | demo1 or demo2 | admin |
| Teacher | /login | demo1 or demo2 | phy1 |
| Student | /login | demo1 | 26a001 |
| Student | /login | demo2 | 26b001 |

## Checks

    npm run lint
    npm run typecheck
    npm test                              isolation, permissions, login, questions, Excel import
    npm run build && npm run test:e2e     whole flow in Microsoft Edge, laptop and phone sizes

Tests use their own databases (`cet_test`, `cet_e2e`) and never touch `cet`.

## Question bank

- A question is a draft, then waits for review, then is approved. Only approved versions can be used in tests.
- An approved version never changes (database trigger). Editing makes a new version, and the old one stays in use until the new one is approved.
- `questions.tenant_id` is empty for the shared bank. Only the platform admin writes it. Colleges read it if their plan has `shared_bank`.
- Answers and explanations are in `answer_keys`. Code that serves a running test must not read that table.
- Nothing can be approved until someone confirms the right to use it (database check).
- Chapters and topics load once from `src/db/syllabus-data.ts`. After that, edit them on the Syllabus page.
- `npm run db:seed` adds demo questions to the demo colleges if they have none.

## Importing and AI drafting

- Questions read from a file or drafted by AI wait in `question_batches`, seen only by the person who made them. From there they can only be sent for review.
- Database triggers refuse a version that is approved without waiting for review, and refuse to put an unapproved version in use.
- `src/features/imports/`: `word.ts` and `pdf.ts` turn a file into lines, and `paper.ts` finds the questions and the answer key in them. Anything unclear becomes a note that a person must clear.
- Word keeps equations, pictures and automatic numbers, but not equations made with the old MathType. PDF loses equation layout and pictures. Scans are refused.
- AI drafting is off until `AI_MONTHLY_BUDGET_USD` is set in `.env`, with a sign-in or key:

      ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

- Each run sets aside the most it could cost before it starts (`budget.ts`), then records the cost at list prices. Each plan's monthly number of questions is `plans.ai_questions`.
- Only the subject, class, chapter, topics and the teacher's note are sent, plus the drafted questions for the second check. Prices and the model name are at the top of `ai.ts`.
- Tests use a stand-in for the AI service (`tests/fake-ai.ts`), so they cost nothing and say nothing about how good real drafts are.

## Tests and results

- Publishing freezes the paper (`published_papers`, no answers in it) and its key (`paper_keys`). The database refuses changes to both.
- `src/features/tests/attempts.ts` is everything a student's browser can reach during a test. It must never read a key. A test checks this.
- The exam screen (`exam-session.ts`) writes each answer to the device first, then sends it until the server confirms. `public/sw.js` lets the page reopen without internet. It works only in a production build.
- The server decides when time is up, plus 30 seconds for the last save. Later answers are kept and shown to the teacher, who decides whether they count.
- Attempts past their time are submitted when anyone opens a page that needs them. There is no background worker.
- Corrections are added to `key_changes`, never edited. Each one marks every finished attempt again in the same transaction.
- Exam patterns come from secondary sources and stay "not checked" until the platform admin compares them with the official bulletin.

## Launch parts

- `deploy/` holds the server setup: Caddy (HTTPS and fixed files), copies of the app, and PostgreSQL with pgBackRest backups.
- `src/lib/gate.ts` is the line at the door for starting, saving and submitting. Its places must fit the database connections in `src/db/connect.ts`.
- Platform admins need a code from their phone in production. In development it is asked only if the admin has set it up.
- Colleges record guardian consent on the Consent page. New attempts need it only when the college switches that on.
- "Erase details" removes a turned-off student's name, login and consent. Marks stay without a name. The login ID stays in the activity log, which cannot be changed.
- `src/db/errors.ts` removes values from database errors, so that names and passwords cannot reach a log.
- `npm run load` is the load test. It refuses to run beside real colleges.

## Rules that keep colleges apart

- Read and write college data only through `withTenant()` in `src/db/tenant.ts`.
- Take the tenant ID from the session, never from a form or URL.
- A new table with college data needs `tenant_id`, a row-level security policy, and foreign keys that include `tenant_id`.
  Copy the pattern in `src/db/migrations/0001_security.sql`. `tests/unit/isolation.test.ts` fails if you forget.
