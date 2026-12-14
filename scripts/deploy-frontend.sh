#!/usr/bin/env bash
# Publica frontend/dist no Amplify Hosting (deploy manual por zip, sem CI/CD).
# Uso: scripts/deploy-frontend.sh <AmplifyAppId> [branch]
# O zip é gerado com Python para gravar caminhos com "/": o Compress-Archive
# do Windows grava "\" e o Amplify não encontra os assets (404).
set -euo pipefail

app="${1:?uso: scripts/deploy-frontend.sh <AmplifyAppId> [branch]}"
branch="${2:-main}"
root="$(cd "$(dirname "$0")/.." && pwd)"
zip="$(mktemp -d)/site.zip"
# tr -d '\r': o AWS CLI no Windows termina linhas com CRLF.
awsq() { aws "$@" --output text | tr -d '\r'; }

npm run build -w frontend --prefix "$root"
python - "$root/frontend/dist" "$zip" <<'PY'
import pathlib, sys, zipfile
root = pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as z:
    for f in root.rglob('*'):
        if f.is_file():
            z.write(f, f.relative_to(root).as_posix())
PY

read -r job url < <(awsq amplify create-deployment --app-id "$app" --branch-name "$branch" \
  --query '[jobId, zipUploadUrl]')
curl -sSf -X PUT -H 'Content-Type: application/zip' --data-binary @"$zip" "$url" > /dev/null
aws amplify start-deployment --app-id "$app" --branch-name "$branch" --job-id "$job" > /dev/null

for _ in $(seq 30); do
  status="$(awsq amplify get-job --app-id "$app" --branch-name "$branch" --job-id "$job" \
    --query 'job.summary.status')"
  echo "job $job: $status"
  case "$status" in SUCCEED) exit 0 ;; FAILED | CANCELLED) exit 1 ;; esac
  sleep 5
done
exit 1
