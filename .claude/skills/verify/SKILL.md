---
name: verify
description: Drive the Mako web app (TanStack Start frontend on the Docker local stack) in a real browser at 390, 1440 and 1920 px. Use to prove any frontend change works for a user: public pages (/, /login, /register) and the signed-in /dashboard.
---

# Verify the Mako frontend

Surface: the web UI in `apps/frontend`. Backend and data come from the Docker local stack (`docs/system/local-testing.md`). Primary harness: `scripts/drive.mjs` (Playwright driving the installed Google Chrome). A manual browser (Claude in Chrome, devtools) works for anything the script does not cover.

## Launch

1. Stack, from the worktree you are verifying: `pnpm local:up` then `pnpm local:seed`. Both are safe to repeat. A cold first run builds the image and can take 5+ minutes; if it fails with `postgres is unhealthy` on a busy machine, run it again.
   - Compose project `mako-local` and ports are fixed, so only one stack exists on the machine. If `bash scripts/doctor.sh` already shows the workers healthy, reuse that stack and do not tear it down. Do not start it twice.
   - The compose `frontend` service mounts the directory that ran `pnpm local:up` and serves it on `:3000`.
2. Dev server on a port of your choice (needed when another ticket owns `:3000`, and the way to drive a different worktree than the stack's):
   `cd apps/frontend && MAKO_BACKEND_API_ORIGIN=http://127.0.0.1:8788 pnpm exec vite dev --port "$VERIFY_PORT" --strictPort > "${TMPDIR:-/tmp}/vite-$VERIFY_PORT.log" 2>&1 &` and record `$!`; stop it with `kill <pid>` and then `pkill -f "vite dev --port $VERIFY_PORT"` (pnpm leaves a child). Default port is `3000` (`VERIFY_PORT=3000`); when `:3000` is the stack's own frontend container, skip this step and drive it directly.
3. Install the harness once (outside the repo, no repo dependency): `bash scripts/setup-harness.sh`.

Ready means `bash scripts/doctor.sh` exits 0.

## Doctor

`VERIFY_PORT=<port> bash .claude/skills/verify/scripts/doctor.sh` (read-only). Checks: Docker stack `mako-local` workers healthy on `:8788`, seeded learner can sign in, the app answers on `VERIFY_PORT` with a 200 on `/login`, Google Chrome exists, harness installed. Non-zero exit names the failing check.

## Drive

`VERIFY_PORT=<port> node .claude/skills/verify/scripts/drive.mjs [--routes /,/login,/register,/dashboard] [--widths 390,1440,1920] [--label <name>]`

For every route and width it: loads the page, saves a full-page screenshot, records the document title, body background and computed font, horizontal overflow, console errors, and HTTP 4xx/5xx responses (favicon ignored). Every route other than `/`, `/login`, `/register` runs signed in as `learner@mako.test` (set `VERIFY_USER=<email>` for another seeded user, such as `admin@mako.test`) (session cookie obtained from the workers API with the stack's trusted origin `http://localhost:3000`, then set on `localhost`; cookies are shared across ports, so any `VERIFY_PORT` works). On `/login` it also tabs through every control and records each control's focus outline, then repeats one hover check with reduced motion emulated and records the computed `transition` of links and buttons.

Output: `report.json` plus PNGs under `$VERIFY_EVIDENCE` (default `$TMPDIR/mako-verify/<label>`, label defaults to `run`; the script prints the path). Exit code 1 when any page has horizontal overflow, console errors, a 4xx/5xx response, or a navigation failure. The script prints the report path. Read the screenshots; the JSON only proves what it measures.

Pages that need other user flows (interviews, billing, settings) are not in the script yet: sign in with the seeded user and use the feature files in `features/`.

## Evidence

Show the real user path: screenshots of the rendered page at each width, plus the measured values. Never edit app code to make a check pass. Evidence stays outside the repo. Seeded users (password `LocalDevPassw0rd!`): `learner@mako.test` (10 credits), `interviewer@mako.test`, `verified@mako.test`, `admin@mako.test`.

## Cleanup

Kill only what you started: the vite PID you recorded (`kill <pid>`), nothing by process name. Stop the stack with `pnpm local:down` only if you started it and nobody else is using it; data stays in Docker volumes. Evidence under `$VERIFY_EVIDENCE` stays.

## Features

See `features/README.md` for the feature map.
