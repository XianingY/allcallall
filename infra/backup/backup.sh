#!/usr/bin/env bash
#
# AllCallAll — automated database backup.
#
# Dumps MySQL (logical, per-schema) and snapshots Redis (RDB copy), rotates
# local retention, and optionally ships to an offsite location (rclone/scp).
# Designed to be driven by systemd timer or cron; never blocks on network.
#
# Env overrides:
#   MYSQL_DSN / MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASSWORD
#   REDIS_HOST / REDIS_PORT / REDIS_PASSWORD
#   BACKUP_DIR (default /var/backups/allcallall)
#   RETAIN_DAYS (default 30)
#   OFFSITE_CMD (optional, e.g. "rclone copy %s remote:allcallall-backups")
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/allcallall}"
RETAIN_DAYS="${RETAIN_DAYS:-30}"
MIN_DUMP_BYTES="${MIN_DUMP_BYTES:-1024}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
LOG_PREFIX="[backup ${TS}]"

log() { echo "${LOG_PREFIX} $*"; }
fail() { echo "${LOG_PREFIX} ERROR: $*" >&2; exit 1; }

mkdir -p "${BACKUP_DIR}"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

parse_dsn() {
  local dsn="${MYSQL_DSN}"
  dsn="${dsn%%\?*}"
  MYSQL_USER="${dsn%%:*}"
  local rest="${dsn#*:}"
  MYSQL_PASSWORD="${rest%@*}"
  rest="${rest##*@}"
  local addr
  case "${rest}" in
    tcp\(*|unix\(*)
      rest="${rest#*\(}"
      addr="${rest%%\)*}"
      ;;
    *)
      addr="${rest%%/*}"
      ;;
  esac
  MYSQL_HOST="${addr%%:*}"
  MYSQL_PORT="${addr##*:}"
  [[ "${MYSQL_HOST}" == "${MYSQL_PORT}" ]] && MYSQL_PORT=3306
  [[ -n "${MYSQL_HOST}" ]] || return 1
}

backup_mysql() {
  if [[ -n "${MYSQL_DSN:-}" ]]; then
    parse_dsn || fail "could not parse MYSQL_DSN into host/port/user/password"
  fi
  MYSQL_PWD="${MYSQL_PASSWORD:-}" mysqldump \
    --single-transaction --routines --triggers --all-databases \
    --result-file="${TMP}/mysql.sql" \
    -h"${MYSQL_HOST:-127.0.0.1}" -P"${MYSQL_PORT:-3306}" \
    -u"${MYSQL_USER:-root}" \
    || fail "mysqldump failed"
  gzip -f "${TMP}/mysql.sql"
  log "mysql dump complete ($(du -h "${TMP}/mysql.sql.gz" | cut -f1))"
}

backup_redis() {
  if ! command -v redis-cli >/dev/null 2>&1; then
    log "WARN: redis-cli not found; skipping redis backup"
    return 0
  fi
  REDISCLI_AUTH="${REDIS_PASSWORD:-}" redis-cli \
    -h "${REDIS_HOST:-127.0.0.1}" -p "${REDIS_PORT:-6379}" \
    --no-auth-warning BGSAVE >/dev/null || {
      log "WARN: redis BGSAVE failed; skipping redis backup"
      return 0
    }
  for _ in $(seq 1 30); do
    local in_progress
    in_progress="$(REDISCLI_AUTH="${REDIS_PASSWORD:-}" redis-cli \
      -h "${REDIS_HOST:-127.0.0.1}" -p "${REDIS_PORT:-6379}" \
      --no-auth-warning INFO persistence 2>/dev/null \
      | awk -F: '/^rdb_bgsave_in_progress:/{gsub(/\r/,"",$2); print $2}')"
    [[ "${in_progress:-0}" == "0" ]] && break
    sleep 1
  done
  local dump_dir dump_path
  dump_dir="$(REDISCLI_AUTH="${REDIS_PASSWORD:-}" redis-cli \
    -h "${REDIS_HOST:-127.0.0.1}" -p "${REDIS_PORT:-6379}" \
    --no-auth-warning CONFIG GET dir 2>/dev/null | tail -1)"
  dump_path="${dump_dir}/dump.rdb"
  if [[ -n "${dump_dir}" && -f "${dump_path}" ]]; then
    cp "${dump_path}" "${TMP}/redis.rdb"
    log "redis rdb copied from ${dump_path}"
  else
    log "WARN: redis rdb not found at ${dump_path}; skipping redis backup"
  fi
}

rotate() {
  find "${BACKUP_DIR}" -name 'allcallall-*.tar.gz' -mtime "+${RETAIN_DAYS}" -delete 2>/dev/null || true
}

ship_offsite() {
  [[ -z "${OFFSITE_CMD:-}" ]] && return 0
  local archive="$1"
  local -a raw_parts=() cmd_parts=()
  read -r -a raw_parts <<< "${OFFSITE_CMD}"
  for token in "${raw_parts[@]}"; do
    cmd_parts+=("${token//%s/${archive}}")
  done
  log "shipping offsite: ${cmd_parts[*]}"
  "${cmd_parts[@]}" || log "WARN: offsite ship failed (non-fatal)"
}

main() {
  log "starting backup"
  backup_mysql
  backup_redis
  local archive="${BACKUP_DIR}/allcallall-${TS}.tar.gz"
  tar -czf "${archive}" -C "${TMP}" .
  local size
  size="$(stat -c %s "${archive}" 2>/dev/null || stat -f %z "${archive}")"
  if [[ "${size}" -lt "${MIN_DUMP_BYTES}" ]]; then
    fail "archive is ${size} bytes, below MIN_DUMP_BYTES=${MIN_DUMP_BYTES}"
  fi
  log "archive written: ${archive} (${size} bytes)"
  rotate
  ship_offsite "${archive}"
  log "backup finished"
}

main "$@"
