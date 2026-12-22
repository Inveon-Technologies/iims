# Inveon LMS

A subscription platform on which an institute runs all its branches.

Built so far:

- **Foundation:** sign-in, institutes, branches, four roles, separate data for each
  customer, a record of every change, and backups.
- **Teaching:** courses made of several subjects, a syllabus of chapters and topics,
  batches with a timetable, teachers and students, topic progress, and notes shared as links.
- **Enquiries and admission:** walk-ins, public forms with a link and QR code, follow-up
  calls, and admission that carries the details over and invites the student.
- **Fees:** discounts and instalments, payments by cash, UPI, card, bank or cheque, printable
  receipts that can be cancelled but never edited, a list of who has to pay, and a
  collection report by day and month.
- **Attendance:** a class code that changes every 10 seconds, confirmed by a live selfie or
  the phone's fingerprint lock, a distance warning, teacher approval, and staff start and
  finish times. Camera, location and fingerprint need `https` (or `localhost`).
- **Reminders:** fees due and missed classes by email and by WhatsApp from the institute's
  own number, and a daily email to staff about calls to make. The owner turns them on.
- **Overview and spreadsheets:** this month's figures for each branch, downloads of students,
  fees, receipts, attendance, staff times and enquiries, and an import of up to 500 students
  that shows every row before it saves.

## Run it on your computer

You need Node.js 22 or later and Docker.

```sh
npm install
docker compose up -d
cp .env.example .env      # then fill in AUTH_SECRET
npm run db:migrate
npm run dev
```

Open http://localhost:3000. Without `SMTP_URL`, emails are not sent. They are saved in
`.mail/`, and each file contains the link you need.

## Who can do what

| | Owner | Branch admin | Teacher | Student |
| --- | --- | --- | --- | --- |
| See branches | All | Their own | Their own | Their own |
| Add, close or reopen a branch | Yes | No | No | No |
| Edit branch details and attendance location | Yes | Their own | No | No |
| Invite branch admins | Yes | No | No | No |
| Invite teachers and students | Yes | To their own branch | No | No |
| Stop or restore access | Everyone but owners | Teachers and students in their branch | No | No |
| Change courses and the syllabus | Yes | Read only | Read only | Courses they study, read only |
| Add a batch | Yes | In their own branch | In their own branch | No |
| Put people in a batch | Yes | From their own branch | Students they already teach | No |
| Mark topics, share notes | Yes | In their own branch | In their own batches | No |
| Enquiries, forms and admissions | All | Their own branch | No | Their own admission |
| Fees, payments and receipts | All | Their own branch | No | See their own |
| Student attendance | All | Their own branch | Their batches | Mark and see their own |
| Staff times | All | Their own branch, not themselves | Record and see their own | No |
| Import students, download reports | All | Their own branch | No | No |
| See sent messages, try one again | All | Their own branch | No | No |
| Set up reminders and WhatsApp | Yes | No | No | No |
| See the activity record | All | Their own branch | No | No |
| Change institute settings | Yes | No | No | No |

One person can belong to several branches or institutes with the same login.

## How data is kept separate

PostgreSQL enforces the table above itself, using row-level security in
`db/migrations`. The app uses two limited database users:

- `lms_app` reads and changes institute data, and only through those rules.
- `lms_auth` handles sign-in and cannot see institute data.

The public enquiry form uses `asVisitor(...)`. A visitor can read no table, and reaches the
data only through the functions `get_enquiry_form` and `submit_enquiry`. The reminder sender
works the same way, through `queue_messages`, `claim_messages` and `finish_message`.

Always query institute data through `asUser(userId, ...)` in `src/db`. A query made any
other way returns nothing. When you add a table, enable row-level security on it, write its
policies, attach the `record_change` trigger, and add tests like those in `tests/db`. Write
read policies with a set, such as `batch_id in (select app_private.visible_batches())`, because
a check that runs once per row is slow on large tables. A test fails if a table has no
row-level security.

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` and `npm run typecheck` | Code checks |
| `npm test` | Unit tests, and tests that try to cross every data boundary |
| `npm run build && npm run test:e2e` | Real browser tests, on desktop and phone sizes |

Tests create their own databases and remove them. They need an admin user on the database
server; set `TEST_DATABASE_URL` if yours is not the one from `compose.yaml`. The browser
tests need `npx playwright install chromium` once. All of this runs on every pull request.

## Put it live

1. On the database server, run `scripts/create-database.sql` with a strong password.
2. Set every value in `.env.example`, with strong, different passwords and an `https` address.
3. Build and run the `migrate` image, then the `app` image, from the `Dockerfile`.
4. Put the app behind a proxy that sets `X-Forwarded-For` itself. Sign-in limits depend on it.
5. Point an uptime monitor at `/api/health`, and set `ERROR_WEBHOOK_URL` for error alerts.
6. Keep the app running all the time, because it looks for reminders to send every minute.
   Several copies can run at once: each message is taken by one of them.
7. Keep `AUTH_SECRET` the same. It also protects the saved WhatsApp tokens, so after a change
   each institute has to enter its token again.
8. Run `scripts/backup.sh` every day and copy the file to storage somewhere else.

Never edit a migration that has already run on a live database. Add a new file instead.

## Backups

`scripts/backup.sh` saves the whole database to one file. `scripts/restore-check.sh` loads
that file into a separate empty database and compares it with the live one. Run the check
regularly, because a backup that has never been restored is only a hope.
