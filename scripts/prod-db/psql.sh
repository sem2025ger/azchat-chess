#!/usr/bin/env bash
set -euo pipefail
# Never put connection credentials in argv. PGURL is inherited, not expanded
# into a Docker argument. The parsed libpq environment is inherited by name.
exec python3 - "$@" <<'PY'
import os, sys, re
from urllib.parse import urlsplit, unquote, parse_qsl

def fail():
    raise SystemExit("Database connection guard failed; check session pooler URL and project.")

try:
    url = urlsplit(os.environ["PGURL"])
    host = url.hostname or ""
    user = unquote(url.username or "")
    password = unquote(url.password or "")
    database = unquote(url.path.removeprefix("/"))
    query = parse_qsl(url.query, strict_parsing=True)
    if (url.scheme not in ("postgres", "postgresql") or url.fragment or
        not password or database != "postgres" or
        any(k != "sslmode" or v not in ("require", "prefer", "disable") for k,v in query)):
        fail()
    local = host == "127.0.0.1" and url.port == 54322 and user == "postgres"
    production = (re.fullmatch(r"[a-z0-9-]+\.pooler\.supabase\.com", host)
                  and url.port == 5432 and user == "postgres." + os.environ["PROJECT_REF"])
    if not (local or production):
        fail()
    if sys.argv[1:] == ["--guard"]:
        if not production or not os.environ.get("BACKUP_PASSPHRASE"):
            fail()
        sys.exit(0)
except (ValueError, KeyError):
    fail()

values = dict(PGHOST=host, PGPORT=str(url.port), PGUSER=user, PGPASSWORD=password,
              PGDATABASE=database, PGSSLMODE="disable" if local else "require",
              PGCONNECT_TIMEOUT="15")
env = dict(os.environ)
for name in list(env):
    if name.startswith("PG") and name not in ("PGURL", "PG_IMAGE"):
        env.pop(name)
env.update(values)
env.pop("BACKUP_PASSPHRASE", None)
env.pop("PROD_DB_URL", None)
args = sys.argv[1:]
if args[:1] == ["--local-admin"]:
    # Restoring role settings needs the superuser of the throwaway local stack.
    # Production can never take this path.
    if not local:
        fail()
    args = args[1:]
    values["PGUSER"] = env["PGUSER"] = "supabase_admin"
if args and args[0] == "--dump":
    if not production or len(args) < 3 or args[1] not in ("--db-url", "--remote"):
        fail()
    # pgconn v1.14.3 fills the missing URL fields from PG* env.
    os.execvpe("supabase", ["supabase", "db", "dump",
        args[1] + "=postgresql://?sslmode=require", *args[2:]], env)
cmd = ["docker", "run", "--rm", "--network", "host",
       "-e", "PGURL", *[item for k in values for item in ("-e", k)],
       "-v", os.environ["GITHUB_WORKSPACE"] + ":/w:ro",
       "-v", os.environ["WORK"] + ":/b:ro", "-w", "/w",
       os.environ["PG_IMAGE"]]
if args == ["--rehearsal-dump"]:
    if not local:
        fail()
    # The plain dump is only hashed. A stable key makes both digests comparable.
    args = ["pg_dump", "--create", "--restrict-key=ChessAZRehearsalDigest"]
else:
    args = ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", *args]
os.execvpe("docker", cmd + args, env)
PY
