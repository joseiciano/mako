SHELL := /bin/bash

REPO_ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
BOOTSTRAP_SCRIPT := $(REPO_ROOT)scripts/bootstrap.sh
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

## Dispatch the staging deployment orchestrator from the staging branch.
.PHONY: deploy-staging
deploy-staging:
	gh workflow run deploy.yml --ref staging -f environment=staging

## Dispatch the production deployment orchestrator from the main branch.
.PHONY: deploy-production
deploy-production:
	gh workflow run deploy.yml --ref main -f environment=production
