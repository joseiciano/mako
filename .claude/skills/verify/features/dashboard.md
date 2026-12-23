# Dashboard

Signed-in learner landing at `/dashboard`.

## Sub-features
- Authenticated redirect: without a session the route redirects to `/login`.
- Learner dashboard content for `learner@mako.test`.

## How to get to it (user POV)
Sign in at `/login` as `learner@mako.test` / `LocalDevPassw0rd!`, land on `/dashboard`.

## Driving it with scripts/drive.mjs
`VERIFY_PORT=3000 node .claude/skills/verify/scripts/drive.mjs --routes /dashboard`
The script signs in through the workers API, sets the session cookie, and records the final URL; a final URL of `/login` means the session was rejected.

## Gotchas
- Needs `pnpm local:seed` first; the doctor checks sign-in.
- Session cookie is injected, not typed through the form, so the form path itself is only covered by hand.
