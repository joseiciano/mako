#!/usr/bin/env bash
# Set up Stripe for one environment and write the values into its gitignored env file.
#
# Usage:
#   scripts/stripe-setup.sh <staging|production> <path/to/.env file> [--live] [--yes]
#
# Thin wrapper around packages/shared-backend/scripts/setup-stripe-env.mjs.
# It calls the Stripe API with the keys you enter, so it never runs in CI.
# It does not upload anything: load the values into the environment's Doppler
# config afterwards (`doppler secrets upload --config <stg|prd> <envfile>`).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO_ROOT/packages/shared-backend/scripts/setup-stripe-env.mjs"
USAGE="Usage: $0 <staging|production> <path/to/.env file> [--live] [--yes]"

ENVIRONMENT="${1:-}"
ENV_FILE="${2:-}"

if [[ "$ENVIRONMENT" != "staging" && "$ENVIRONMENT" != "production" ]] || [[ -z "$ENV_FILE" || "$ENV_FILE" == --* ]]; then
  echo "$USAGE" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

command -v node >/dev/null 2>&1 || { echo "Node is not installed. The script needs Node 22.18 or newer." >&2; exit 1; }
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' \
  || { echo "Node $(node -v) is too old. The script needs Node 22.18 or newer." >&2; exit 1; }

exec node "$SCRIPT" "$@"
