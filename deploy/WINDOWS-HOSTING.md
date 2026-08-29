# Windows hosting on the existing Datacom PC

This project is assigned ports that do not conflict with the existing PM2
applications on this machine:

- frontend: `127.0.0.1:3100`
- PostgreSQL API: `127.0.0.1:4100`
- PostgreSQL: `127.0.0.1:5432`

The frontend and API are managed by `ecosystem.config.cjs` and use the bundled
Node 24 runtime. Existing PM2 applications continue to use the system Node 20
runtime.

## Cloudflare Tunnel public hostname rules

Create the path-specific rule before the catch-all rule for the chosen domain:

1. Path `api/*` -> `http://127.0.0.1:4100`
2. No path (catch-all) -> `http://127.0.0.1:3100`

The API accepts both `/api/...` and unprefixed paths. Product images uploaded
from the dashboard are served from `/api/media/...` by the API process.

## PostgreSQL bootstrap

Run `deploy\\create-postgres-database.ps1` in PowerShell and enter the local
PostgreSQL `postgres` administrator password when prompted. The password is not
written to disk or printed.

Run these statements as the local PostgreSQL administrator, substituting the
same generated password stored in `.env`:

```sql
CREATE ROLE datacom_web LOGIN PASSWORD 'generated-password';
CREATE DATABASE datacom_website OWNER datacom_web;
```

Then run with the bundled Node runtime:

```powershell
& $nodePath "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" run postgres:setup
& $nodePath "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" run postgres:import-catalog
& $nodePath "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" run build
```

Start both processes with the existing PM2 installation and save the process
list after health checks pass.

Run `deploy\\install-user-startup.ps1` once to add a hidden startup shortcut.
It starts only `datacom-web` and `datacom-api` from this project's PM2 config
when the Windows user signs in.
