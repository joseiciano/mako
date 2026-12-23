#!/bin/sh
port="${VERIFY_PORT:-3000}"
api="${VERIFY_API:-http://localhost:8788}"
tools="${VERIFY_TOOLS:-${TMPDIR:-/tmp}/mako-verify-tools}"
fail=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }
check "workers healthy at $api" "curl -fsS -m 5 $api/health || curl -fsS -m 5 -o /dev/null $api/api/auth/ok"
check "seeded learner signs in" "curl -fsS -m 10 -X POST $api/api/auth/sign-in/email -H 'content-type: application/json' -H 'origin: http://localhost:3000' -d '{\"email\":\"learner@mako.test\",\"password\":\"LocalDevPassw0rd!\"}'"
check "app answers on :$port /login" "test \"\$(curl -s -m 20 -o /dev/null -w '%{http_code}' http://localhost:$port/login)\" = 200"
check "Google Chrome installed" "test -x '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'"
check "harness installed (run setup-harness.sh)" "test -d $tools/node_modules/playwright-core"
exit $fail
