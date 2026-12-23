# IIMS

Inveon Institute Management System: a subscription platform on which an institute runs all its branches.

Built so far:

- **Foundation:** sign-in, institutes, branches, five roles, separate data for each
  customer, a record of every change, and backups. Team members get only the work the owner ticks.
- **Safe sign-in:** a second step with a code from the phone, which the owner can require from staff, a list of
  signed-in devices with a limit for students, the consent of a parent before a student under 18 is invited, and a
  file with everything kept about a person.
- **Everyday:** notices to a branch or batch, a calendar with holidays, and one search over everything a person may see.
- **Teaching:** courses made of several subjects, a syllabus of chapters and topics,
  batches with a timetable, teachers and students, topic progress, and notes as links, files or text with formulas. A course can be copied.
- **Enquiries and admission:** walk-ins, public forms with a link and QR code, follow-up
  calls, and admission that carries the details over and invites the student. Enquiries also come from a
  spreadsheet and from the form on the institute's own website.
- **Leads:** filled-in forms from Facebook and Instagram ads, and first messages to the institute's
  WhatsApp Business number, become enquiries by themselves, due for a call the same day.
- **Offers:** shown on enquiry forms and beside each enquiry they fit, and sent by email and
  WhatsApp to people who agreed. Every message has a link to stop them.
- **Fees:** discounts and instalments, payments by cash, UPI, card, bank or cheque, printable
  receipts that can be cancelled but never edited, a list of who has to pay, and a
  collection report by day and month. Refunds go back by hand or through Razorpay with their own number, and
  receipts become tax invoices when GST is turned on. Receipts and slips carry the institute's logo.
- **Assignments:** a teacher gives work to a batch with files and a private marking guide.
  Students hand in photos, a PDF or a text, and get marks and comments back, or are asked to do
  it again. The deadline can be strict, or late work can be accepted and shown as late. Marks can be given by criteria.
- **AI assistant:** reads handed-in work, also handwriting on photos, and suggests marks and comments.
  The teacher checks them and returns the work, or lets the assistant return an assignment by itself when it is
  sure. It also drafts questions for the question bank. The owner turns it on, and it needs a Claude API key.
- **Online classes:** a teacher plans classes with their own Zoom, Google Meet or other link, once or
  every week. Students get the link by joining at class time, ask questions, give feedback and
  watch the recording. The teacher sees who joined and marks attendance from that list.
- **Quizzes and exams:** teachers share a question bank and prepare online quizzes with a time limit,
  or type in the marks of an exam on paper. Questions can hold a picture and formulas, and each student can get
  a random set. Choices and numbers are marked by themselves, written
  answers by the teacher. Right answers and marks stay hidden until the results are released.
- **Progress, points and certificates:** a student sees marks by month, attendance, syllabus, points and badges.
  The owner or branch admin gives certificates, which anyone can check by their link or QR code.
- **Attendance:** a class code that changes every 10 seconds, confirmed by a live selfie or
  the phone's fingerprint lock, a distance warning, teacher approval, and staff start and
  finish times. Camera, location and fingerprint need `https` (or `localhost`). Fingerprint machines of ZKTeco,
  eSSL and others can send their times too, which wait for approval.
- **Reminders:** fees due and missed classes by email and by WhatsApp from the institute's
  own number, and a daily email to staff about calls to make. The owner turns them on.
- **Overview and spreadsheets:** this month's figures for each branch, downloads of students,
  fees, receipts, attendance, staff times and enquiries, and an import of up to 500 students
  that shows every row before it saves.
- **Salaries:** pay by month, hour, class or share of fees, leave without pay, advances that are taken back, extra money and deductions, salary slips that can be cancelled but
  never edited, and a split of one salary between branches so that each sees its own cost.
- **Online payment:** students pay fees by UPI, card or net banking through the institute's own
  Razorpay account, staff send a payment link to a parent, and the receipt writes itself.
- **Phone app:** the site as an app for Android and iPhone, with a scanner for attendance codes, the phone's
  fingerprint or face lock, and notifications about fees, missed classes and calls. See `mobile/README.md`.
- **Courses on sale:** a public page for each batch on sale at `/learn/<institute>`. Whoever pays joins the batch at once.
- **Subscriptions:** a free trial, plans with a limit on students, branches and files, and payment to Inveon with an invoice. An
  institute that runs out keeps its data and daily work, and only cannot add students.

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
| Plan online classes, answer questions | All | Their own branch | Their batches | Join, ask and give feedback |
| Give and mark assignments | All | Their own branch | Their batches | Hand in and see their own |
| Use the question bank | Change all | Change their own questions | Change their own questions | |
| Prepare, mark and release quizzes | All | Their own branch | Their batches | Take them and see their own results |
| Progress and points of students | All | Their own branch | Their batches | See their own |
| Give and cancel certificates | All | Their own branch | No | Open and share their own |
| Student attendance | All | Their own branch | Their batches | Mark and see their own |
| Staff times | All | Their own branch, not themselves | Record and see their own | No |
| Set pay, prepare and pay salaries | All | Teachers in their own branch | See their own slips | No |
| Divide a salary between branches | Yes | See their branch's part | No | No |
| Make and send offers | All | Their own branch | No | No |
| Ask the AI assistant to check work | All | Their own branch | Their batches | No |
| Import students, download reports | All | Their own branch | No | No |
| See sent messages, try one again | All | Their own branch | No | No |
| Set up reminders, WhatsApp, Meta leads and the AI assistant | Yes | No | No | No |
| See the activity record | All | Their own branch | No | No |
| Change institute settings | Yes | No | No | No |
| Turn on online payment, choose a plan | Yes | No | No | No |
| Pay fees online, or make a payment link | Make links | Make links in their own branch | No | Pay their own |

Inveon's own staff have separate screens at `/inveon`, for plans, trials and subscriptions. They
see an institute's contact details and numbers but none of its students, and each visit shows in
the institute's activity record. Add someone who has signed up with
`npm run inveon:staff -- add person@example.com`.

A team member does only what the owner or branch admin ticked: enquiries, admissions, fees, teaching, or staff
times and salaries. In that area they can do what a branch admin can, in one branch or in all of them. Teachers can
get such an area too. Nobody approves their own times or pays themselves, except the owner.

One person can belong to several branches or institutes with the same login.

## How data is kept separate

PostgreSQL enforces the table above itself, using row-level security in
`db/migrations`. The app uses two limited database users:

- `lms_app` reads and changes institute data, and only through those rules.
- `lms_auth` handles sign-in and cannot see institute data.

The public enquiry form uses `asVisitor(...)`. A visitor can read no table, and reaches the
data only through functions such as `get_enquiry_form` and `submit_enquiry`. The reminder sender
works the same way, through `queue_messages`, `claim_messages` and `finish_message`, and so do
online payments, through `claim_online_payments` and `settle_online_payment`,
leads, through `claim_leads` and `finish_lead`, and AI checks, through `claim_checks` and `finish_check`.

## How online payments are confirmed

The app never trusts the browser that comes back from Razorpay. It asks Razorpay itself, when the
person returns and also every minute from its timer, so a receipt comes even when they close the
window. Institutes need no webhook. Each student has one open link at a time. When fees are paid
another way, the open link is cancelled, and money that still comes in late is listed on the Fees
page for staff to refund or record. `src/lib/razorpay.ts` is the only file that knows Razorpay.

To try it without real money, use Razorpay's test keys. Students do not see the button until the
institute saves live keys.

Always query institute data through `asUser(userId, ...)` in `src/db`. A query made any
other way returns nothing. When you add a table, enable row-level security on it, write its
policies, attach the `record_change` trigger, and add tests like those in `tests/db`. Write
read policies with a set, such as `batch_id in (select app_private.visible_batches())`, because
a check that runs once per row is slow on large tables. A test fails if a table has no
row-level security.

## How the phone app works

The app in `mobile/` shows this site, so a change here is in the app at once, without a new version in the
stores. It adds `window.InveonApp` to each page, which `src/lib/phone-app.ts` describes, and pages use it when it
is there. `inApp()` in `src/lib/in-app.ts` tells the server that a page is open in the app. Use it to hide what
Apple and Google do not allow there: buying digital things, such as a subscription or an online course, without
their own payment system. Fees for classes at a branch may be paid in the app.

Teachers and students install the Android app from the page `/app`, without the Play Store. When the site is live, run
`mobile/create-signing-key.sh` once on the server and follow what it shows, then see `mobile/README.md` for the two
settings in GitHub.

A reminder that is written down for someone with the app also gets a row for channel `push`, by a database trigger.
It goes through Expo's notification service, names no amounts and no people, and opens the right page.

Anyone can delete their account at `/account`. The login and personal details go at once, and the institute keeps its
own records, such as receipts and marks.

## How leads and AI checks work

Meta calls `/api/leads/<code>` for each new lead. The app checks Meta's signature with the institute's
app secret, saves the call, and fetches the answers from Meta a moment later with the page's token.
What cannot become an enquiry, such as a form without a phone number, is listed on the Enquiries page.
`src/lib/meta.ts` is the only file that knows Meta.

A teacher's request for an AI check waits in `work_checks` until the timer sends the work to the Claude
API, in `src/lib/ai-checks.ts`. The student's name is not sent. The answer is only a suggestion: marks
are saved when the teacher returns the work.

## How fingerprint machines and other websites connect

Machines with a menu called ADMS or Cloud server call `/iclock/...` on this site. They know only their serial
number, so a time from a machine always waits for a person's approval. No fingerprint is ever sent or stored. Many
machines cannot use `https`, so `deploy/Caddyfile` lets this one path through on port 80. Any other proxy must do the same.

Another website can send enquiries to `POST /api/enquiry/<code of a form>`, as a plain web form or as JSON, with `name`,
`phone`, and if wanted `email`, `course`, `message` and `offers=yes`. The page of each enquiry form has the
code to copy. Without JSON the visitor lands on the thank-you page.

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` and `npm run typecheck` | Code checks |
| `npm test` | Unit tests, and tests that try to cross every data boundary |
| `npm test` in `mobile/` | Rules of the phone app |
| `npm run build && npm run test:e2e` | Real browser tests, on desktop and phone sizes |

Tests create their own databases and remove them. They need an admin user on the database
server; set `TEST_DATABASE_URL` if yours is not the one from `compose.yaml`. The browser
tests need `npx playwright install chromium` once. All of this runs on every pull request.

## Put it live

The whole site runs in Docker on one Linux server with 2 processors, 4 GB of memory and 30 GB of disk or more. After the
first set-up, GitHub tests, builds and installs every change that is merged into `main`.

1. **Address.** Point the site's address, such as `iims.example.com`, at the server's IP address with an A record.
   For a first try, the free address that comes with a Hostinger server works too.
2. **Server.** Sign in to an Ubuntu 24.04 server as root and run this line. It asks for the address and the
   email account, then installs everything, closes the other ports and starts a daily backup.

   ```bash
   bash <(curl -fsSL https://raw.githubusercontent.com/Inveon-Technologies/iims/main/deploy/deploy.sh)
   ```

   When another website already uses ports 80 and 443, the script leaves it and the firewall alone, and shows
   how to make the address lead to IIMS. If that website's nginx runs in a container, with certbot in another one,
   `/opt/iims/deploy/deploy.sh nginx` connects them and gets the certificate. It tests the settings before nginx
   takes them. Run it again after that container is built again.
3. **GitHub.** The script ends with a key. Save it as the
   [repository secret](https://github.com/Inveon-Technologies/iims/settings/secrets/actions/new) `DEPLOY_KEY`.
   The key can start an update on this server and nothing else. `/opt/iims/deploy/deploy.sh key` shows it again.
   If someone else has seen it, `/opt/iims/deploy/deploy.sh new-key` replaces it.
4. **First deploy.** Open [Deploy](https://github.com/Inveon-Technologies/iims/actions/workflows/deploy.yml) and press
   "Run workflow". From then on it runs by itself. GitHub's computers must be able to reach the server's SSH port.
   On Amazon, open ports 22, 80 and 443 to everyone in the security group, and give the server an Elastic IP.
5. Keep a copy of `/opt/iims/deploy/.env` in a password manager. The optional Razorpay, Claude and Google keys
   go in that file too. Run `/opt/iims/deploy/deploy.sh` after a change in it.
   `/opt/iims/deploy/deploy.sh email` changes only the email account.
6. Sign up on the site, confirm the email, then add yourself as Inveon staff:
   `docker compose -f /opt/iims/deploy/compose.yaml run --rm migrate npm run inveon:staff -- add you@example.com`
7. Open the first plan at `/inveon/plans` when you want limits to start. None apply before that.
8. Copy `/opt/iims/deploy/backups` to storage in another place every day, and point an uptime monitor at
   `/api/health`. Set `ERROR_WEBHOOK_URL` for error alerts.
9. For the Android app, save the site's address as the
   [repository variable](https://github.com/Inveon-Technologies/iims/settings/variables/actions/new) `SITE_URL`, as the
   script shows. Then run `/opt/iims/mobile/create-signing-key.sh` and follow what it shows. `mobile/README.md` has
   the full steps.

Each deploy saves the database, applies its changes, then starts the new version. If that does not start,
the server goes back to the version before, and the deploy shows as failed on GitHub. Changes to the
database are not undone, so a new version must leave it usable for the one before. The images are kept on GitHub as
`ghcr.io/inveon-technologies/iims-app` and `iims-migrate`.

Keep these in mind on any other kind of hosting:

- The app must run all the time, because it looks for reminders, payments, leads and AI
  checks every minute. Several copies can run at once: each takes different ones.
- The proxy in front must set `X-Forwarded-For` itself, because sign-in limits depend on it.
- Keep `AUTH_SECRET` the same. It protects the saved WhatsApp and Facebook tokens and Razorpay secrets, so after
  a change each institute has to enter them again.

Never edit a migration that has already run on a live database. Add a new file instead.

## Backups

`scripts/backup.sh` saves the whole database to one file. `scripts/restore-check.sh` loads
that file into a separate empty database and compares it with the live one. Run the check
regularly, because a backup that has never been restored is only a hope.
