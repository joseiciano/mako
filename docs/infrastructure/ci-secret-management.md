# Secret management in CI Pipeline

Doppler holds the staging and production values. The `stg` and `prd` configs
sync into the `staging` and `production` GitHub Environments. Unmasked keys
sync as GitHub Variables, and masked keys sync as GitHub Secrets.

To provision an environment:

```bash
make bootstrap-staging
```

Use `make bootstrap-production` for production. The `bootstrap-*` target runs
`scripts/bootstrap.sh` under `doppler run`, so no env file is necessary. See
`docs/system/system-design/ci-cd.md` for the key inventory and the full runbook.
