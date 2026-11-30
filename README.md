# 🍼 Baby Journal (Self-Hosted)

A private, secure, self-hosted web app for sharing a child's major life milestones with family and close friends — grandparents, uncles, aunts — away from traditional social networks.

This is a real, running personal project (built for one family's use), shared publicly as-is in case it's useful to others who want the same thing for their own family.

<p align="center">
  <img src="public/screenshots/1920_1080.png" alt="Landing page, desktop" width="90%">
</p>
<p align="center">
  <img src="public/screenshots/1080_1920.png" alt="Landing page, mobile" width="35%">
</p>

## ✨ Key Features

- **Chronological Timeline**: A news feed to post everyday photos, videos, and little anecdotes.
- **Guessing Game Module**: An interactive game before the baby's arrival allowing loved ones to guess the birth date, name, weight, and height.
- **Calendar**: A month view combining custom events and milestones (first steps, first tooth, first word...) with feed posts.
- **Progressive Web App (PWA)**: The app can be installed directly on an iOS or Android smartphone home screen (icon, full-screen mode) without having to go through the App Store.
- **Strict Access Management**: Authentication via Magic Link or email. Secure invitation system managed by the administrator, with fine-grained per-circle permissions so different posts/events can be shown to different groups of relatives.
- **Web Push Notifications**: New posts, comments, reactions, and milestones, with per-type opt-out and quiet hours.

## 🛠️ The "Golden Stack"

- **Full-Stack Framework**: [Next.js (App Router)](https://nextjs.org/) with **TypeScript**.
- **Database & Backend**: [Supabase](https://supabase.com/)
  - *PostgreSQL* for relational data.
  - *Supabase Auth* for SSR (Server-Side Rendering) authentication.
  - *Supabase Storage* for isolated media hosting (photos/videos).
  - *Realtime* for live admin-panel updates.
- **Design & UI**: Tailwind CSS, Shadcn UI, Lucide Icons.
- **Emails**: React Email templates, sent via [Resend](https://resend.com/) (or any SMTP-compatible relay).
- **Logging**: [Pino](https://getpino.io/) for lightweight, structured JSON logs, perfect for production debugging.

See `CLAUDE.md` for the architectural rules this codebase follows (server/client split, Server Actions, auth checks, etc.), `docs/Le petit monde.md` for the documentation hub (architecture, features, guides; Obsidian-friendly wikilinks), and `docs/z-index.md` for the app's z-index scale (which tier to use for modals, popovers, dropdowns, etc.).

## 🖥️ Infrastructure & Hosting

The reference deployment (mine) targets total data sovereignty:

- A home server running **Proxmox**, containers via **Docker**.
- Public exposure via a Cloudflare Tunnel or reverse proxy.

None of this is required by the app itself, though — see below for a fully local/generic setup, or use a hosted [Supabase](https://supabase.com/) project instead of self-hosting.

## 📋 Prerequisites

- [Node.js](https://nodejs.org/) 20+ and [pnpm](https://pnpm.io/) (or use [mise](https://mise.jdx.dev/) to get both pinned automatically).
- [Docker](https://www.docker.com/) (for self-hosting Supabase and/or building the app's own image).
- A Supabase project: either [supabase.com](https://supabase.com/) (free tier works), or self-hosted via their [Docker bundle](#-supabase-backend-self-hosted) (below).

## 🚀 Quick Start (Local Dev)

1. Clone the repository, `pnpm install`.
2. Get a Supabase project (hosted or [self-hosted](#-supabase-backend-self-hosted)) and grab its URL + publishable (anon) key.
3. Copy `.env.local.example` to `.env.local` and fill in `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` (see the file for the full list if you also want push notifications/email working locally). If you use mise, copy `mise.toml.example` to `mise.toml` instead — same variables, plus the tasks below.
4. Apply the database schema: `mise run db_push` (or `pnpm supabase db push --db-url "..."` directly — see [Database Migrations](#-database-migrations)).
5. `pnpm dev` and open `http://localhost:3000`.

## 🗃️ Database Migrations

Schema changes are tracked as SQL files in `supabase/migrations/` using the Supabase CLI (already a devDependency). The remote Postgres (reached via the Supavisor pooler at `${SUPABASE_DB_HOST}:${POSTGRES_PORT}`) tracks which migrations it has applied in a `supabase_migrations.schema_migrations` table, so `db_push` is idempotent: on a fresh database it runs every migration (acting as init), on an existing one it only runs what's new.

- **Create a migration**: `mise run db_migration_new <name>` — scaffolds an empty, timestamped file in `supabase/migrations/`. Write the `ALTER TABLE` / `CREATE TABLE` / etc. SQL by hand.
- **Apply pending migrations**: `mise run db_push` — connects with `sslmode=disable` (the pooler doesn't negotiate TLS on this connection type). It can fail repeatedly with `tls error (server refused TLS connection)` even though `mise run db_migration_status` connects fine with the same URL — retrying the task doesn't help. Running the same command through `mise exec` with `--debug` does connect, and also prints the real error if something else is wrong (e.g. a migration applied on the database but missing locally):

  ```sh
  mise exec -- bash -c 'pnpm supabase db push --debug --db-url "postgres://postgres.${POOLER_TENANT_ID}:${POSTGRES_PASSWORD}@${SUPABASE_DB_HOST}:${POSTGRES_PORT}/postgres?sslmode=disable"'
  ```

  The debug output includes every SQL message, so filter out the `PG Send`/`PG Recv` lines (and check it for connection details before pasting it anywhere).
- **Check status**: `mise run db_migration_status` — shows which migrations are applied locally vs. on the remote database.

Not using mise? Run the equivalent `supabase` CLI commands directly with your own `--db-url`; see `mise.toml.example` for the exact connection string shape.

There is currently no Postgres Row-Level Security on these tables — authorization is enforced entirely in the Next.js app layer (`src/utils/actions/access.ts`). Fine for a small, invite-only, trusted-but-not-fully-trusted family circle; keep that in mind before adapting this for a larger or less-trusted user base.

## 🔌 Supabase Backend (Self-Hosted)

Supabase itself (Postgres, Auth, Storage, Realtime, Kong) isn't vendored in this repo — it runs from the official [self-hosting Docker bundle](https://github.com/supabase/supabase/tree/master/docker), separately from the Next.js app. (Skip this section entirely if you're using a hosted supabase.com project instead.)

To set it up:

```bash
git clone --depth 1 https://github.com/supabase/supabase.git
cp -r supabase/docker docker
cd docker && cp .env.example .env
```

Fill in `docker/.env` (`POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, etc. — see [Supabase's self-hosting guide](https://supabase.com/docs/guides/self-hosting/docker)) so they match the values the app is configured with (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SERVICE_ROLE_KEY` in your `.env.local`/`mise.toml`), then `docker compose up -d` from `docker/`. This repo's `docker/` is gitignored — the app only stores the values it connects with, never the backend stack itself.

## 🐙 Full Stack in One Command

`docker-compose.full.yml` brings up the app *and* the self-hosted Supabase stack above together, for trying the whole thing out on one machine with nothing external. It uses Compose's `include:` (requires Compose v2.20+) to pull in `docker/docker-compose.yml` as-is — Supabase's own bundle stays the source of truth, this just adds the app service alongside it on the same network.

1. Clone Supabase's bundle into `docker/` and fill in `docker/.env`, exactly as in [Supabase Backend (Self-Hosted)](#-supabase-backend-self-hosted) above.
2. Copy `.env.full.example` to `.env` (repo root) and fill it in. `SUPABASE_PUBLISHABLE_KEY` / `SERVICE_ROLE_KEY` must exactly match `ANON_KEY` / `SERVICE_ROLE_KEY` in `docker/.env` — same JWTs, shared by Supabase's gateway and by the app.
3. `docker compose -f docker-compose.full.yml up -d --build`
4. Apply the app's schema to the now-running (but empty) Postgres: `mise run db_push` (or the plain `supabase db push` form — see [Database Migrations](#-database-migrations)).

The app talks to Supabase over the internal Docker network at `http://kong:8000` (Kong, Supabase's API gateway) rather than `localhost`, since both are containers in the same Compose project.

## 🐳 Docker Build & Deploy

The app itself ships as a multi-stage `Dockerfile` (deps → build → standalone runner). All app config (`SITE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SERVICE_ROLE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, etc.) is read at request time as plain runtime env vars — none of it is baked into the image at build time, so a single image works unmodified for any self-hoster. (The one exception is `NEXT_PUBLIC_COMMIT_SHA`, shown in the footer's commit-history dialog — genuinely inlined into the client bundle, so it's a build arg, not runtime config.)

- **Prebuilt image (recommended)**: pull `ghcr.io/baptistebergmann/lepetitmonde:latest` (multi-arch: amd64 + arm64, built by CI on every push to `main`) and run it with your own env vars — no build step needed. `docker-compose.portainer.yml` is a ready-made stack for this: set `image:` to the GHCR image, fill in the runtime env vars, deploy.
- **Build it yourself**: `./scripts/build-docker-image.sh` — builds a local `lepetitmonde:local` image for your current platform. Useful if you want to build from a fork/branch instead of the published image. (`mise run docker_build_push` is a leftover from an older private-registry setup and isn't part of the release flow.)
- **My own workflow**: the image is never built locally — pushing to `main` is the build step. CI (`.github/workflows/ci.yml`) typechecks and lints, builds amd64 and arm64 on native runners, and publishes the merged multi-arch image to GHCR as `latest`, `main` and the short commit SHA (check progress with `gh run watch`). Once that run is green, the same GHCR image is deployed via a Portainer stack (`docker-compose.portainer.yml`, `pull_policy: always`) that injects runtime secrets. `mise run portainer_redeploy` calls the Portainer API to recreate the stack and re-pull the image (same as the UI's "Pull and redeploy"), so a new GHCR push can be picked up from the CLI instead of clicking through the Portainer UI. Needs `PORTAINER_URL` / `PORTAINER_API_KEY` (User settings > Access tokens) / `PORTAINER_STACK_ID` (the numeric id in the stack's URL) set in `mise.toml`.

For local-only testing, `docker compose build && docker compose up` (root `docker-compose.yml`) builds and runs the image directly — see `.env.docker.example` for the required vars.

## 🔗 Connect an MCP client

Baby admins can drive a baby's data from an MCP client through the remote endpoint `https://<your-host>/api/mcp` (Streamable HTTP, stateless).

1. In **Settings > Connected apps**, name a token, pick an expiry (30 days, 90 days or never) and create it. The token (`lpm_...`) is shown once; only its hash is stored. You can hold 10 active tokens.
2. Add the server to Claude Code (the reveal dialog shows this command ready to paste):
   ```bash
   claude mcp add --transport http lepetitmonde https://<your-host>/api/mcp --header "Authorization: Bearer lpm_..."
   ```
3. Tools:
   - `list_babies`: every baby you belong to, with your `accessLevel` and the `areas` you can use.
   - To-do: `list_todos`, `add_todo`, `set_todo_done`, `delete_todo`, `move_todo`. Admin only, and the baby's to-do page must be enabled.
   - Tracker: `get_tracker_status`, `list_tracker_entries`, `add_tracker_entry`, `start_tracker_timer`, `stop_tracker_timer`, `delete_tracker_entry`. The baby's tracker page must be enabled, and viewers can use them when the page role is viewer. Times accept ISO 8601 with `Z`/offset or local `YYYY-MM-DDTHH:mm` in an optional `timeZone` (default: the baby's latest entry zone, `America/Toronto` (Montréal) when there is none).
   - Buy list: `list_buy_list`, `mark_bought`, `add_buy_list_item`, `remove_from_buy_list`. The buy-list page must be enabled; any member can list and tick, adding and removing needs an admin and the inventory page. `remove_from_buy_list` clears the item's target and keeps the inventory item.
   - Calendar: `list_events`, `list_circles`, `add_event`. `list_events` and `add_event` need the calendar page enabled. Viewers only see events shared with their circles; `list_circles` (no page needed) and `add_event` need an admin. `add_event` with no `circleIds` is visible to admins only, and a `life_stage` event notifies the family like the web app.
   - Inventory: `list_inventory`, `update_inventory_quantities`. Admin only, and the inventory page must be enabled. Quantities are absolute values; `target: null` takes the item off the buy list.
   - Anecdotes: `list_anecdotes` (paged: pass `nextCursor` back as `cursor`), `add_anecdote`. The anecdotes page must be enabled. Viewers only see anecdotes shared with their circles; `add_anecdote` needs an admin, has no photo support, and always notifies the family like the web app. With no `circleIds` it is visible to admins only.
   - Digest: `get_digest` (`period` `day` or `week`, optional `date` and `timeZone`) summarises tracker totals, open to-dos and upcoming events. Sections you can't use (page disabled, or to-dos for a non-admin) are listed in `omitted`.

   Each tool allows what the web app allows you: a disabled page blocks its tools.

Revoking a token in Settings takes effect on the next call. A token is also revoked automatically when its owner stops being an admin of any baby. Claude Desktop and other clients that let you set a request header work the same way.

### OAuth clients

Clients that can't send a header sign in through OAuth 2.1 instead (the app is its own authorization server: discovery, dynamic client registration, PKCE S256). Only admins of at least one baby can approve a connection. No token to create:

- **Claude.ai and the Claude mobile app**: Settings > Connectors > Add custom connector > `https://<your-host>/api/mcp`, then sign in to Lepetitmonde and allow access. The mobile app uses the connector added on the web.
- **Gemini CLI**: add the server to `~/.gemini/settings.json`, then run `/mcp auth lepetitmonde`. The browser must be on the same machine, because the callback is `http://localhost:7777/oauth/callback`.
  ```json
  { "mcpServers": { "lepetitmonde": { "httpUrl": "https://<your-host>/api/mcp" } } }
  ```
- **Claude Code without a header**: `claude mcp add --transport http lepetitmonde https://<your-host>/api/mcp`, then `/mcp` > Authenticate.

OAuth connections show in **Settings > Connected apps**, where you can disconnect them. An access token lasts 1 hour; a connection stays alive while it is used at least every 30 days (refresh tokens rotate, and reusing an old one disconnects the app) and is cut off after 90 days, when the client must reconnect. Connections are revoked automatically when the owner stops being an admin of any baby. `SITE_URL` must be the public origin of the app: every advertised URL and the token audience come from it. `/api/mcp`, `/api/oauth/*` and `/.well-known/*` must be reachable without a Cloudflare challenge.

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## 📄 License

[PolyForm Noncommercial 1.0.0](LICENSE) — free to use, fork, and modify for noncommercial purposes. This is a personal project shared for others' benefit, not a product looking for commercial contributions.
