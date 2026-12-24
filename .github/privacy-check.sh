#!/usr/bin/env bash
# Fails if tracked files contain raw listening payloads or credential-shaped
# strings. Run in CI on every push, and locally with: npm run privacy-check
set -euo pipefail
PATTERNS='sb_secret_[A-Za-z0-9]{8}|eyJhbGciOi[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|LISTENBRAINZ_TOKEN=[0-9a-f-]{20}|SUPABASE_SERVICE_ROLE_KEY=(sb_|ey)|-----BEGIN [A-Z ]*PRIVATE KEY|"recording_msid"[[:space:]]*:[[:space:]]*"[0-9a-f-]{36}"|"listened_at"[[:space:]]*:[[:space:]]*1[0-9]{9}|"inserted_at"[[:space:]]*:[[:space:]]*1[0-9]{9}|"raw_payload"[[:space:]]*:|"ms_played"[[:space:]]*:'
if hits=$(git grep -n -I -E "$PATTERNS" -- . ':!package-lock.json' ':!.github/privacy-check.sh'); then
  echo "Privacy check failed: tracked files contain listening data or secrets:" >&2
  echo "$hits" | cut -c1-160 >&2
  exit 1
fi
blocked=$(git ls-files | grep -E -i '(^docs/audit/|^exports?/|^backups?/)|\.(bundle|csv|tsv|sqlite3?|db|dump|zip|parquet)$|StreamingHistory|Streaming_History|endsong|my_spotify_data/' || true)
if [ -n "$blocked" ]; then
  echo "Privacy check failed: data files are tracked:" >&2
  echo "$blocked" >&2
  exit 1
fi
# A notebook that has been run holds figures and tables (see report/strip_outputs.py)
if ran=$(git grep --cached -l -E '"(output_type|image/[a-z+]+)"[[:space:]]*:|"execution_count"[[:space:]]*:[[:space:]]*[0-9]' -- '*.ipynb'); then
  echo "Privacy check failed: notebooks are tracked with their outputs:" >&2
  echo "$ran" >&2
  exit 1
fi
echo "Privacy check passed."
