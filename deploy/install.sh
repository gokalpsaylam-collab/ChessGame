#!/usr/bin/env bash
set -euo pipefail
trap 'echo "Kurulum durdu. Satır $LINENO" >&2' ERR
die(){ echo "$*" >&2; exit 1; }
[[ $EUID == 0 ]] || die "sudo bash deploy/install.sh ile çalıştırın."
cd "$(dirname "$0")"
[[ -f ../server/index.ts && -f ../src/core/ChessEngine.ts ]] || die "Git kopyasında server ve src dizinleri gerekli."
. /etc/os-release
case "$ID:$VERSION_CODENAME" in
 ubuntu:jammy|ubuntu:noble|ubuntu:resolute|debian:bookworm|debian:trixie) ;;
 *) die "Bu dağıtım desteklenmiyor: $PRETTY_NAME";;
esac
if ! command -v curl >/dev/null || ! command -v openssl >/dev/null || ! command -v docker >/dev/null; then
 apt-get update
 apt-get install -y --no-remove ca-certificates curl openssl
fi
if ! command -v docker >/dev/null; then
 for dep in containerd runc podman-docker docker.io; do
  if dpkg-query -W -f='${Status}' "$dep" 2>/dev/null | grep -q 'install ok installed'; then die "$dep mevcut. Çakışma olmaması için Docker kurulmadı."; fi
 done
 if ! grep -qs 'download.docker.com/linux/' /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/chess-docker.asc
  chmod 644 /etc/apt/keyrings/chess-docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/chess-docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/chess-docker.list
  apt-get update
 fi
 apt-get install -y --no-remove docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
 systemctl enable --now docker
fi
docker info >/dev/null || die 'Docker servisi çalışmıyor.'
docker compose version || die 'Mevcut Docker için Compose v2 gerekiyor.'
config=/etc/chess-civilizations
envfile="$config/server.env"
install -d -m 0700 "$config"
if [[ ! -e "$envfile" ]]; then
  [[ -z "$(docker ps -aq --filter label=com.docker.compose.project=chess-civilizations)" ]] || die "Mevcut kurulum bulundu. Önce server.env dosyasını geri yükleyin."
  [[ -z "$(docker volume ls -q --filter name=chess-civilizations_chessdata)" ]] || die "Mevcut veritabanı bulundu. Önce server.env dosyasını geri yükleyin."
  (
    umask 077
    db=$(openssl rand -hex 32)
    invite=$(openssl rand -hex 32)
    metrics=$(openssl rand -hex 32)
    set -C
    printf 'CHESS_HOST=chess.invalid\nCHESS_DB_PASSWORD=%s\nCHESS_INVITE_SECRET=%s\nCHESS_METRICS_TOKEN=%s\n' "$db" "$invite" "$metrics" > "$envfile"
  )
fi
compose=(docker compose --env-file "$envfile" -f compose.yaml)
"${compose[@]}" config --quiet
"${compose[@]}" up -d --build --wait --wait-timeout 180
"${compose[@]}" ps
curl -fsS --max-time 8 http://127.0.0.1:18787/health
echo
