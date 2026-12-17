#!/bin/sh
# 超信云 • Linux cluster installer. Secrets never travel as command arguments.
set -eu
umask 077
cd "$(dirname "$0")"
die(){ printf '%s\n' "$1" >&2; exit 1; }
# A restrictive extraction umask can leave public files readable only by
# the host user. Docker preserves those modes, but runs as different UIDs.
bundle_mode(){
  test -f "$1" && test ! -L "$1" || die "Extract the regular release file $1."
  [ "$(stat -c %a "$1")" != "$2" ] || return 0
  [ "$(stat -c %h "$1")" = 1 ] || die "Use an independent copy of $1."
  chmod "$2" "$1" || die "Restore the packaged permissions of $1."
}
variant=''
default_project=chaoxinyun-cluster
if [ "${CXY_SINGLE:-0}" = 1 ]; then
  variant=:compose.single.yaml
  default_project=chaoxinyun-single
  unset COMPOSE_PROFILES
fi
action=${1:-up}
case "$action" in
  prepare|validate|up|status|scale|stop|run|bind-admin-phone) ;;
  *) die 'Usage: ./init.sh prepare [local|external] | validate | up | status | bind-admin-phone [native] | scale N | stop | run [master|slave]' ;;
esac
test ! -L .env && test ! -L data && test ! -L .cluster-initialized || die 'Use a private directory without symlinks for .env or data.'
if [ -d data ] && [ -n "$(ls -A data)" ]; then
  die 'Previous local data found. Back it up and migrate to PostgreSQL before using a new installation directory.'
fi
readval(){
  # Generated .env is a literal data file. Do not execute arbitrary lines.
  awk -v key="$1" 'index($0,key "=")==1 {n++;value=substr($0,length(key)+2);sub(/\r$/,"",value)} END {if(n>1) exit 2;print value}' .env
}
checkhex(){
  v=$(readval "$1")
  [ "${#v}" -eq 64 ] && printf '%s' "$v"|grep -Eq '^[a-f0-9]+$' || die "Invalid $1. Restore the original secret."
}
prepare(){
  kind="$1"
  case "$kind" in local|external) ;; *) die 'Use local or external.' ;; esac
  if [ -f .env ]; then
    expected=compose.yaml
    if [ "$kind" = local ]; then expected=compose.yaml:compose.data.yaml; fi
    [ "$(readval COMPOSE_FILE)" = "$expected$variant" ] || die 'Existing node mode differs. Use the original launch script and directory.'
    [ "$(readval CXY_STORAGE)" = "$kind" ] || die 'Storage mode or existing configuration differs. Restore the matching .env or use a new folder.'
    chmod 600 .env
    echo 'Existing configuration preserved.'
    return
  fi
  [ ! -e .cluster-initialized ] || die 'Missing .env for this installation. Restore its original .env before continuing.'
  if [ "$kind" = local ] && command -v docker >/dev/null; then
    project=${COMPOSE_PROJECT_NAME:-$default_project}
    for volume in cxy_pg cxy_redis; do
      if docker volume inspect "${project}_$volume" >/dev/null 2>&1; then
        die 'Data volumes already exist. Restore the matching .env or use a different COMPOSE_PROJECT_NAME, network and port for a new installation.'
      fi
    done
  fi
  command -v openssl >/dev/null || die 'Please install OpenSSL first.'
  temp=$(mktemp ./.env.XXXXXX)
  trap 'rm -f "$temp"' EXIT
  session=$(openssl rand -hex 32)
  crypto=$(openssl rand -hex 32)
  {
    printf 'CXY_STORAGE=%s\nSESSION_SECRET=%s\nCRYPTO_SECRET=%s\n' "$kind" "$session" "$crypto"
    if [ "$kind" = local ]; then
      pg=$(openssl rand -hex 32)
      admin=$(openssl rand -hex 32)
      cache=$(openssl rand -hex 32)
      printf 'COMPOSE_FILE=compose.yaml:compose.data.yaml%s\nPG_ADMIN_PASSWORD=%s\nPG_PASSWORD=%s\nREDIS_PASSWORD=%s\n' "$variant" "$admin" "$pg" "$cache"
      printf 'SQL_DSN=postgres://cxy:%s@postgres:5432/chaoxinyun?sslmode=disable\nREDIS_CONN_STRING=redis://:%s@redis:6379/0\n' "$pg" "$cache"
    else
      printf 'COMPOSE_FILE=compose.yaml%s\nSQL_DSN=\nREDIS_CONN_STRING=\n' "$variant"
    fi
    cat <<'ENV'
CXY_PORT=3000
CXY_NET_PREFIX=172.28.241
CXY_WORKERS=2
SQL_MAX_OPEN_CONNS=16
SQL_MAX_IDLE_CONNS=4
SQL_MAX_LIFETIME=300
REDIS_POOL_SIZE=12
SYNC_FREQUENCY=15
SESSION_COOKIE_SECURE=false
SESSION_COOKIE_TRUSTED_URL=
CXY_SMS_ACCESS_KEY_ID=
CXY_SMS_ACCESS_KEY_SECRET=
CXY_SMS_SECURITY_TOKEN=
CXY_SMS_DAILY_LIMIT=500
ENV
  } > "$temp"
  ln "$temp" .env
  rm -f "$temp"
  trap - EXIT
  chmod 600 .env
  echo 'Created .env. Store a secure backup before accepting traffic.'
  [ "$kind" = local ] || echo 'Set SQL_DSN and REDIS_CONN_STRING in .env before starting.'
}

if [ "$action" = prepare ]; then prepare "${2:-local}"; exit 0; fi
if [ ! -f .env ]; then
  [ "$action" = up ] || die 'Run ./init.sh prepare first.'
  prepare local
fi
chmod 600 .env
storage=$(readval CXY_STORAGE)
case "$storage" in
 local) files=compose.yaml:compose.data.yaml; for key in PG_ADMIN_PASSWORD PG_PASSWORD REDIS_PASSWORD; do checkhex "$key"; done ;;
 external) files=compose.yaml ;;
 *) die 'Unrecognized .env. Restore the original PostgreSQL configuration.' ;;
esac
files="$files$variant"
checkhex SESSION_SECRET
checkhex CRYPTO_SECRET
[ "$(readval COMPOSE_FILE)" = "$files" ] || die 'Use the same launch script and storage mode as the original installation.'
[ "$(readval SESSION_SECRET)" != "$(readval CRYPTO_SECRET)" ] || die 'Secrets must be different.'
dburl=$(readval SQL_DSN)
redisurl=$(readval REDIS_CONN_STRING)
printf '%s\n' "$dburl" | grep -Eq '^postgres(ql)?://[^/?#[:space:]]+/[^/?#[:space:]]+(\?[^#[:space:]]*)?$' || die 'Set SQL_DSN to a PostgreSQL URL with a database name.'
printf '%s\n' "$redisurl" | grep -Eq '^rediss?://[^/?#[:space:]]+(/[0-9]*)?(\?[^#[:space:]]*)?$' || die 'Set REDIS_CONN_STRING to a Redis URL with an optional numeric database.'
case "$dburl$redisurl" in *'$'*) die 'URL-encode dollar signs in PostgreSQL and Redis credentials.' ;; esac
if [ "$storage" = local ]; then
  [ "$dburl" = "postgres://cxy:$(readval PG_PASSWORD)@postgres:5432/chaoxinyun?sslmode=disable" ] &&
  [ "$redisurl" = "redis://:$(readval REDIS_PASSWORD)@redis:6379/0" ] ||
    die 'Bundled data credentials and URLs differ. Restore the previous .env or prepare external storage in a new directory.'
fi
for key in SQL_MAX_OPEN_CONNS SQL_MAX_LIFETIME REDIS_POOL_SIZE SYNC_FREQUENCY CXY_PORT; do
  case "$(readval "$key")" in ''|*[!0-9]*|0*|??????????*) die "Use a positive integer for $key." ;; esac
done
[ "$(readval CXY_PORT)" -le 65535 ] || die 'Invalid port.'
for key in SQL_MAX_IDLE_CONNS CXY_SMS_DAILY_LIMIT; do
  case "$(readval "$key")" in ''|*[!0-9]*|??????????*) die "Use a non-negative integer for $key." ;; esac
done
case "$(readval SESSION_COOKIE_SECURE):$(readval SESSION_COOKIE_TRUSTED_URL)" in
  true:https://?*|false:) ;;
  *) die 'Use SESSION_COOKIE_SECURE=true with your HTTPS origin, or false with a blank URL for private initialization.' ;;
esac
if [ -n "$(readval CXY_SMS_ACCESS_KEY_ID)$(readval CXY_SMS_ACCESS_KEY_SECRET)$(readval CXY_SMS_SECURITY_TOKEN)" ]; then
  [ -n "$(readval CXY_SMS_ACCESS_KEY_ID)" ] && [ -n "$(readval CXY_SMS_ACCESS_KEY_SECRET)" ] || die 'Supply the SMS access ID and secret together.'
fi
# Do not let unrelated shell variables override the validated settings.
for key in SQL_DSN REDIS_CONN_STRING SESSION_SECRET CRYPTO_SECRET SQL_MAX_OPEN_CONNS SQL_MAX_IDLE_CONNS SQL_MAX_LIFETIME REDIS_POOL_SIZE SYNC_FREQUENCY SESSION_COOKIE_SECURE SESSION_COOKIE_TRUSTED_URL CXY_SMS_ACCESS_KEY_ID CXY_SMS_ACCESS_KEY_SECRET CXY_SMS_SECURITY_TOKEN CXY_SMS_DAILY_LIMIT CXY_PORT CXY_NET_PREFIX; do
  value=$(readval "$key")
  export "$key=$value"
done
if [ "$storage" = local ]; then
  for key in PG_ADMIN_PASSWORD PG_PASSWORD REDIS_PASSWORD; do
    export "$key=$(readval "$key")"
  done
fi
if [ "$action" = bind-admin-phone ]; then
  case "${2:-}" in
    native)
      [ "$storage" = external ] || die 'Native nodes require external PostgreSQL and Redis.'
      export CXY_CLUSTER=1 NODE_TYPE=master
      exec ./new-api bind-admin-phone
      ;;
    '') ;;
    *) die 'Use ./init.sh bind-admin-phone [native] and type the mobile number on standard input.' ;;
  esac
fi
if [ "$action" = run ]; then
  [ "$storage" = external ] || die 'Native nodes require external PostgreSQL and Redis URLs. Prepare external mode in a new directory.'
  case "${2:-}" in master|slave) export NODE_TYPE="$2" ;; *) die 'Use ./init.sh run master or ./init.sh run slave.' ;; esac
  test -x ./new-api || die 'Missing executable ./new-api.'
  touch .cluster-initialized
  export CXY_CLUSTER=1 HOST="${HOST:-127.0.0.1}" PORT="${PORT:-$(readval CXY_PORT)}" TRUSTED_PROXIES="${TRUSTED_PROXIES:-none}" DEFAULT_LANGUAGE=zh-CN TZ=Asia/Shanghai SHUTDOWN_TIMEOUT_SECONDS=60
  exec ./new-api --log-dir=
fi
workers=$(readval CXY_WORKERS)
if [ "$action" = scale ]; then
  [ -z "$variant" ] || die 'Use a cluster installation to scale workers.'
  workers=${2:-}
fi
case "$workers" in ''|*[!0-9]*|0*) die 'Worker count must be a positive integer.' ;; esac
[ "$workers" -le 32 ] || die 'At most 32 workers are configured for this load balancer.'
if [ -n "$variant" ]; then workers=0; fi
pool=$(readval SQL_MAX_OPEN_CONNS)
case "$pool" in ''|*[!0-9]*|0*|?????*) die 'Invalid SQL_MAX_OPEN_CONNS.' ;; esac
if [ "$storage" = local ] && [ "$(( (workers+1)*pool ))" -gt 180 ]; then
  die 'Connection pool total exceeds 180. Reduce SQL_MAX_OPEN_CONNS or use external storage.'
fi
export COMPOSE_FILE="$files" CXY_WORKERS="$workers"
compose(){ docker compose --env-file .env "$@"; }
compose config --quiet
case "$action" in
 validate) echo 'Compose configuration validated.' ;;
 up)
   bundle_mode ./new-api 755
   bundle_mode ./haproxy.cfg 644
   if [ "$storage" = local ]; then bundle_mode ./postgres-init.sh 755; fi
   for file in LICENSE NOTICE THIRD-PARTY-LICENSES.md CHAOXINYUN.md; do
     bundle_mode "./$file" 644
   done
   compose build master
   touch .cluster-initialized
   compose up -d --no-build
   echo 'Open /setup through a local connection or SSH tunnel.'
   ;;
 bind-admin-phone) compose exec -T master /usr/local/bin/new-api bind-admin-phone ;;
 status) compose ps ;;
 scale)
   compose up -d --no-build --no-deps --scale "worker=$workers" worker
   temp=$(mktemp ./.env.XXXXXX)
   trap 'rm -f "$temp"' EXIT
   sed "s/^CXY_WORKERS=.*/CXY_WORKERS=$workers/" .env > "$temp"
   mv "$temp" .env
   trap - EXIT
   echo "Worker count saved: $workers."
   ;;
 stop) compose stop ;;
esac
