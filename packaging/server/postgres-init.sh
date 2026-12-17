#!/bin/sh
# Only invoked by the official PostgreSQL image on an empty data volume.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv cxy_pass CXY_DB_PASSWORD
CREATE ROLE cxy LOGIN PASSWORD :'cxy_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER DATABASE chaoxinyun OWNER TO cxy;
ALTER SCHEMA public OWNER TO cxy;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
