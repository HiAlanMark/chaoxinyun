#!/bin/sh
# One PostgreSQL-backed API process. Reuse the cluster credential checks and data services.
set -eu
cd "$(dirname "$0")"
export CXY_SINGLE=1
case "${1:-up}" in
  run) exec ./init.sh run master ;;
  prepare|up|validate|status|stop|bind-admin-phone) exec ./init.sh "$@" ;;
  *) echo 'Usage: ./single.sh prepare [local|external] | validate | up | status | stop | run | bind-admin-phone [native]' >&2; exit 2 ;;
esac
