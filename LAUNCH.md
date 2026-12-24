# Launch guide

How to put the platform on a server in India, keep it healthy, and get it back after a disaster.

## Before real students use it

- [ ] Product name decided (`src/lib/brand.ts`) and web address bought
- [ ] Written ownership agreement with your college
- [ ] A lawyer has checked the college agreement, the consent form (`/college/consent/form`) and `/privacy`
- [ ] Exam patterns compared with the official bulletins (Platform > Exam patterns)
- [ ] Server set up, first backup made, and **a restore rehearsed on a second server**
- [ ] Load test run on that server, while it is still empty
- [ ] Outside monitoring sends you an email when a check fails
- [ ] Guardian consent recorded, and required, in each college
- [ ] Trial with 50 students, then 500, then everyone

## What to rent

| | Suggested | Why |
|---|---|---|
| Server | Ubuntu 24.04, 8 processor cores (dedicated, not shared), 16 GB memory, 200 GB SSD, in Mumbai or another Indian region | See "What the load test showed" |
| Backup storage | A private bucket with an S3-type address in India, from a **different company or account** | If one account is lost or hacked, the other survives |
| Web address | Any `.in` or `.com` name, with an A record to the server | The security certificate is then automatic |

For the 50-student trial, 4 cores and 8 GB are enough.

On the storage, turn on versioning or object lock if it has it, and give the server a key that works for this one bucket only.

## Set up the server

Allow only ports 22, 80 and 443 in the provider's firewall. Sign in with an SSH key, not a password.

    curl -fsSL https://get.docker.com | sh
    git clone <your private repository> cet && cd cet/deploy
    cp .env.example .env && chmod 600 .env
    nano .env                                 # fill in every value
    docker compose up -d --build --wait

Keep a copy of `deploy/.env` in a password manager. **Without `BACKUP_PASSWORD`, no backup can be read.**

Make your own platform login. It prints the password once, and the first sign-in connects your phone:

    docker compose run --rm migrate npm run admin -- add <login-id> "<your name>"

Then open `https://<your address>/platform/login`. If you lose the password or the phone, use `reset` in place of `add` with the login ID.

Do not run `db:seed` there. It refuses anyway: demo data is for a developer's computer.

## Update to a new version

Not during a test.

    git pull
    docker compose up -d --build --wait

Students lose the connection for a few seconds. Exam answers stay on their device and are sent again by themselves.

## Monitoring

Use any uptime service that sends email, and have it open these every minute:

| Address | Fails when |
|---|---|
| `/api/health/app` | The app or the database is down |
| `/api/health/backup` | No backup for a day, recent changes are not reaching the storage, or the disk is over 85% full |
| `/api/health/errors` | Any page has failed unexpectedly in the last 10 minutes |

The reasons are on **Platform > System**. Logs: `docker compose logs app --since 1h`.

## Backups

A full backup is made on Sundays and a smaller one on other days, between 2 and 5 am. In between, every change goes to the storage within about a minute. Everything is encrypted before it leaves the server. Any moment in the last 4 to 5 weeks can be brought back.

    docker compose exec -u postgres db pgbackrest --stanza=cet info     # list the backups

### Bring it back

On a new server, install Docker, get the code, and copy your saved `.env` into `deploy/`. Then, there or on the old one:

    sh restore.sh                                # the newest state
    sh restore.sh "2027-01-15 10:30:00+05:30"     # as it was at that moment, for example before a mistake

The time must be Indian time, written exactly like that. Anything after it is gone, so write the time down before you start.

Rehearsed on 24 December 2026: the database was deleted, then brought back to a chosen minute in 40 seconds, with all 50,189 answers identical. A real one is larger and takes longer.

Rehearse this every few months on a spare server, with a copy of the storage or a read-only key. Two servers must never write to the same bucket.

## Load test

Run it on the real server **before the first college is added**. It refuses to run if a real college exists.

    docker compose run --rm migrate npm run load -- https://<your address> 5000

It makes 5 colleges with 1,000 students each. They open the pages, all press Start within 10 seconds, answer for a minute, and all submit within 12 seconds. Then it compares every answer and mark with the database.

Afterwards, clear its data. This deletes the whole database, so do it only while there is no real college:

    docker compose down
    docker volume rm cet_dbdata

Then empty the backup bucket too (the old backups belong to the deleted database), and run `docker compose up -d --wait`.

### What the load test showed

On 24 December 2026, on a 16-processor developer computer with 6 copies of the app and 8 GB for Docker. The pretended students and other programs ran on the same computer, so a server of its own may do better or worse. **Repeat it on yours.**

| 5,000 students | Target | Result |
|---|---|---|
| Answers lost | 0 | 0 of 23,742 |
| Wrong or missing marks | 0 | 0 |
| Failed requests | under 1% | 0 |
| 95 in 100 saves finish within | 500 ms | 180 ms |

- When all 5,000 press Start within 10 seconds, the server lets them in a few at a time. Half were in after 17 seconds and the last after 23. The page says that they are in line, tries again by itself, and their time has not started.
- When all submit at once, the last is confirmed after about 22 seconds. Answers stay on the device until then.
- "Told to wait" in the results counts requests that were put off this way. They are not failures.
- Checking a password is slow on purpose: about 50 a second for each copy of the app. Ask students to sign in 10 to 15 minutes before a big test.

## Security

What protects the platform:

- Each college's rows are separated by the database itself, not only by the app.
- The app cannot use the database owner's password. The database has no port on the internet.
- Platform admins need a password and a code from their phone.
- 8 wrong passwords lock an account for 2 minutes. A lock by address would lock out a whole college on one Wi-Fi.
- Browsers run only the app's own scripts, and other sites cannot frame it.
- Uploads are limited, checked by content, and cannot fill the memory when unpacked.
- Errors and logs do not contain names, answers or passwords.

What it does not do:

- Strict mode discourages cheating at home but cannot prevent it.
- It has no protection of its own against a large flood of traffic. Ask your provider about this before a big exam.
- There has been no test by an outside security company. Get one before you sell to many colleges.
- College admins sign in with a password only.

Every month: `npm audit`, then update packages, run all tests, and `docker compose build --pull`.
