#!/usr/bin/env bash
# Browser end-to-end test with two Privy test accounts.
# Usage: e2e/run.sh [BASE_URL] [playwright args...]
# Reads the test accounts from ~/.usora-secrets/privy.json ({ testAccounts: [{email, otp}, {email, otp}] }).
set -euo pipefail
J="$HOME/.usora-secrets/privy.json"
export BASE_URL="${1:-http://localhost:3077}"
shift || true
read_json() { node -e "console.log(require('$J').testAccounts[$1].$2)"; }
export LENDER_EMAIL="$(read_json 0 email)"
export LENDER_OTP="$(read_json 0 otp)"
export BORROWER_EMAIL="$(read_json 1 email)"
export BORROWER_OTP="$(read_json 1 otp)"
pnpm exec playwright test "$@"
