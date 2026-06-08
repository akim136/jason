#!/usr/bin/env bash
# Creates the scoped jason-sync service account and grants least-privilege BigQuery roles.
# Run AFTER datasets.sql and raw_tables.sql have created the datasets.
#
# Usage:
#   bash infra/gcp/setup-gcp.sh                 # reads GCP_PROJECT_ID from .env
#   bash infra/gcp/setup-gcp.sh jason-llm-ops-123456   # or pass the project id explicitly
#
# Prereqs: gcloud and bq installed and authenticated (see the Quickstart in README.md).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# Resolve the project id: first positional arg wins, else GCP_PROJECT_ID from .env.
PROJECT_ID="${1:-}"
if [[ -z "${PROJECT_ID}" && -f "${REPO_ROOT}/.env" ]]; then
  PROJECT_ID="$(grep -E '^GCP_PROJECT_ID=' "${REPO_ROOT}/.env" | head -1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
fi
if [[ -z "${PROJECT_ID}" || "${PROJECT_ID}" == "jason-llm-ops-NNNNNN" ]]; then
  echo "ERROR: no real GCP_PROJECT_ID found. Set it in .env or pass it as the first argument." >&2
  exit 1
fi

SA_NAME="jason-sync"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
KEY_DIR="${HOME}/.secrets"
KEY_PATH="${KEY_DIR}/jason-sync-key.json"

echo "Project:         ${PROJECT_ID}"
echo "Service account: ${SA_EMAIL}"
echo "Key path:        ${KEY_PATH}"
echo

# 1. Create the service account (idempotent: skip if it already exists).
if gcloud iam service-accounts describe "${SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "[1/4] Service account already exists, skipping create."
else
  echo "[1/4] Creating service account ${SA_NAME}..."
  gcloud iam service-accounts create "${SA_NAME}" \
    --project="${PROJECT_ID}" \
    --display-name="Jason sync (D1 to BigQuery)"
fi

# 2. Grant dataEditor on the warehouse DATASETS only (not project-wide). Idempotent.
#    No read access is granted here. Uses a GRANT DCL statement (portable; dataset-level
#    add-iam-policy-binding requires a feature allowlist that is not enabled by default).
echo "[2/4] Granting roles/bigquery.dataEditor on jason_raw, jason_staging, jason_marts..."
# jason-sync both loads raw rows AND runs the code-first transform (builds the staging view +
# marts), so it needs write on all three datasets — and nothing more.
for ds in jason_raw jason_staging jason_marts; do
  bq query --use_legacy_sql=false --project_id="${PROJECT_ID}" \
    "GRANT \`roles/bigquery.dataEditor\` ON SCHEMA \`${PROJECT_ID}\`.${ds} TO \"serviceAccount:${SA_EMAIL}\""
done

# 3. Grant jobUser at the PROJECT level (required to run insert jobs). Idempotent.
echo "[3/4] Granting roles/bigquery.jobUser at project level..."
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/bigquery.jobUser" \
  --condition=None >/dev/null

# 4. Create a key file under ~/.secrets. For a stronger setup, replace this long-lived key
#    with Workload Identity Federation. Guard against minting a second key if one exists.
mkdir -p "${KEY_DIR}"
chmod 700 "${KEY_DIR}"
if [[ -f "${KEY_PATH}" ]]; then
  echo "[4/4] Key already exists at ${KEY_PATH}, skipping create (delete it first to rotate)."
else
  echo "[4/4] Creating service account key at ${KEY_PATH}..."
  gcloud iam service-accounts keys create "${KEY_PATH}" \
    --iam-account="${SA_EMAIL}"
  chmod 600 "${KEY_PATH}"
fi

echo
echo "Done. Verify with:"
echo "  gcloud iam service-accounts describe ${SA_EMAIL} --project=${PROJECT_ID}"
echo "  gcloud projects get-iam-policy ${PROJECT_ID} \\"
echo "    --flatten='bindings[].members' \\"
echo "    --filter='bindings.members:${SA_EMAIL}' \\"
echo "    --format='table(bindings.role)'"
echo "  bq show --format=prettyjson --project_id=${PROJECT_ID} jason_raw   # check the access[] block"
