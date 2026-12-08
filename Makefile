SHELL := /bin/bash

REPO_ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
BOOTSTRAP_SCRIPT := $(REPO_ROOT)scripts/bootstrap.sh
STRIPE_SETUP_SCRIPT := $(REPO_ROOT)scripts/stripe-setup.sh
WRANGLER_BIN_DIR := $(REPO_ROOT)apps/notification-orchestrator/node_modules/.bin

# Doppler configs that hold each deployment environment's values. Doppler
# syncs these configs into the matching GitHub Environments.
DOPPLER_STAGING_CONFIG ?= stg
DOPPLER_PRODUCTION_CONFIG ?= prd

## Run the one-time idempotent bootstrap with values from Doppler:
##   make bootstrap-staging
##   make bootstrap-production
.PHONY: bootstrap-staging bootstrap-production
bootstrap-staging:
	@command -v doppler >/dev/null 2>&1 || { echo "Doppler CLI is not installed." >&2; exit 1; }
	@doppler run --config "$(DOPPLER_STAGING_CONFIG)" -- \
		env PATH="$(WRANGLER_BIN_DIR):$$PATH" "$(BOOTSTRAP_SCRIPT)" staging

bootstrap-production:
	@command -v doppler >/dev/null 2>&1 || { echo "Doppler CLI is not installed." >&2; exit 1; }
	@doppler run --config "$(DOPPLER_PRODUCTION_CONFIG)" -- \
		env PATH="$(WRANGLER_BIN_DIR):$$PATH" "$(BOOTSTRAP_SCRIPT)" production

## Create the Stripe webhook endpoint, write the Stripe values into the env file,
## and sync the catalog. Calls the Stripe API. Afterwards, load the values into the
## environment's Doppler config with `doppler secrets upload`:
##   make stripe-staging ENV_FILE=./.env.staging
##   make stripe-production ENV_FILE=./.env.production STRIPE_ARGS="--live"
## STRIPE_ARGS passes extra flags (--live, --yes) to the script.
ENV_FILE ?=
.PHONY: stripe-staging stripe-production
stripe-staging:
	@test -n "$(ENV_FILE)" || { echo "usage: make stripe-staging ENV_FILE=./.env.staging [STRIPE_ARGS=\"--yes\"]" >&2; exit 1; }
	@bash "$(STRIPE_SETUP_SCRIPT)" staging "$(ENV_FILE)" $(STRIPE_ARGS)

stripe-production:
	@test -n "$(ENV_FILE)" || { echo "usage: make stripe-production ENV_FILE=./.env.production STRIPE_ARGS=\"--live\"" >&2; exit 1; }
	@bash "$(STRIPE_SETUP_SCRIPT)" production "$(ENV_FILE)" $(STRIPE_ARGS)

## Dispatch the staging deployment orchestrator from the staging branch.
.PHONY: deploy-staging
deploy-staging:
	gh workflow run deploy.yml --ref staging -f environment=staging

## Dispatch the production deployment orchestrator from the main branch.
.PHONY: deploy-production
deploy-production:
	gh workflow run deploy.yml --ref main -f environment=production
