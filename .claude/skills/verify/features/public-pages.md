# Public pages

Landing (`/`), sign in (`/login`) and sign up (`/register`), reachable without a session.

## Sub-features
- Landing page.
- Login form (email, password, submit).
- Register form.
- Focus ring and reduced-motion transitions (measured on `/login`).

## How to get to it (user POV)
Open `http://localhost:<VERIFY_PORT>/`, `/login`, `/register`.

## Driving it with scripts/drive.mjs
`VERIFY_PORT=3000 node .claude/skills/verify/scripts/drive.mjs --routes /,/login,/register`
Screenshots: `<route>-<width>.png`. `report.json` has title, background, font, overflow, focus outlines and reduced-motion transitions.

## Gotchas
- Fonts load from Google Fonts; offline runs fall back to `system-ui` and `fontLoaded` is false.
- Submitting login from a port other than 3000 fails the backend origin check. The script does not submit forms.
