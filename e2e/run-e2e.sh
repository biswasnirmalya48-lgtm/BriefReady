#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${E2E_BASE_URL:-http://localhost:3000}"
ARTIFACT_DIR=".playwright-cli/e2e"
RESULT_FILE="${ARTIFACT_DIR}/results.json"
SCRIPT_PATH="e2e/briefready.e2e.js"

if ! command -v playwright-cli >/dev/null 2>&1; then
  echo "Error: playwright-cli is not installed or not on PATH." >&2
  exit 1
fi

mkdir -p "${ARTIFACT_DIR}"
rm -f "${RESULT_FILE}" "${ARTIFACT_DIR}"/fail-*.png

cleanup() {
  playwright-cli close >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Running BriefReady E2E suite against ${BASE_URL}..."

playwright-cli open --browser=chromium "${BASE_URL}" >/dev/null
playwright-cli resize 1440 900 >/dev/null
playwright-cli tracing-start >/dev/null || true

set +e
RAW_OUTPUT="$(playwright-cli run-code --filename="${SCRIPT_PATH}" --raw 2>&1)"
RUN_EXIT=$?
set -e

playwright-cli tracing-stop >/dev/null || true

if [ "${RUN_EXIT}" -ne 0 ]; then
  echo "E2E runner failed (exit ${RUN_EXIT}):" >&2
  echo "${RAW_OUTPUT}" >&2
  playwright-cli screenshot --filename="${ARTIFACT_DIR}/fail-runner.png" >/dev/null 2>&1 || true
  exit "${RUN_EXIT}"
fi

printf '%s\n' "${RAW_OUTPUT}" > "${RESULT_FILE}"

node -e '
const fs = require("fs");
const raw = fs.readFileSync(process.argv[1], "utf8").trim();
const data = JSON.parse(raw);
console.log(`\nBriefReady E2E Summary (${data.baseUrl}): ${data.passed}/${data.total} passed, ${data.failed} failed`);
for (const r of data.results) {
  const icon = r.status === "pass" ? "PASS" : "FAIL";
  console.log(`  [${icon}] ${r.name} (${r.durationMs}ms)`);
  if (r.error) console.log(`         Error: ${r.error}`);
  if (r.screenshot) console.log(`         Screenshot: ${r.screenshot}`);
}
if (data.pageErrors && data.pageErrors.length > 0) {
  console.log(`  [FAIL] Uncaught page errors (${data.pageErrors.length}):`);
  for (const err of data.pageErrors) console.log(`         ${err}`);
  process.exit(1);
}
if (data.failed > 0) {
  process.exit(1);
}
' "${RESULT_FILE}"
