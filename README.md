# lsp

Every port in use on your Mac, and what's behind it: which project, which framework, how long it's been running. Open it in the browser, stop it, or read its logs, without leaving the terminal.

```
 lsp  6 ports · 2 projects · 1 stale                                            live

   PORT   PROJECT                 FRAMEWORK            PID       UP    MEM  REACH
 ❯ 3830   revo › apps/web         ● Next.js          37951   2d 17h   210M  local
   4100   └ apps/api              ● NestJS           37960   2d 17h   1.4G  local
   4000   pulse                   ● Node.js          41022       3h    88M  network
   5433   PostgreSQL 16           ● PostgreSQL       33705   3d 14h     5M  local
   + 12 used by apps and macOS · a to show

 ↑↓ move  o open  k kill  R restart  l logs  n phone  s sort  / filter  ? more  q quit
```

## Use

```bash
lsp                  # the live list, refreshed every 2 seconds
lsp list [--all]     # print it once (--json for JSON)
lsp 3000 [--kill]    # what's on port 3000, and stop it (asks first)
lsp run npm run dev  # start a dev server through lsp: logs in the list, and R restarts it
```

| Key | |
| --- | --- |
| ↑ ↓, PgUp PgDn, Home End | move |
| `o` or Enter | open in the browser (warns first when the port doesn't answer HTTP) |
| `c` | copy the address (the network one when other devices can reach it) |
| `n` | open it on your phone: the network address and a QR code |
| `k` | stop it: the whole dev server, only that process, or (`g`) every port of the project |
| `R` | restart: stop, wait for the port, start the same command again (servers started with `lsp run`) |
| `l` | logs |
| `s` | sort: port (projects together), memory, CPU, uptime |
| `/` | filter by port, project, framework or command |
| `a` | show apps and macOS's own ports too |
| `r` | refresh now |
| `?` | all keys |
| `q`, Esc | quit |

A project's ports are grouped under its first row. Uptime turns yellow for a dev server running for more than 3 days or whose folder is gone; memory turns yellow over 1 GB and red over 2 GB.

## How it knows

- **Ports**: `lsof -iTCP -sTCP:LISTEN`. Processes: `ps`.
- **Project**: from the process's folder (or a path in its command line), up to the nearest `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`…, named after its git repository (`revo › apps/web`).
- **Framework**: the command line first (`next-server`, `vite`, `storybook`…), then the project's dependencies, then the runtime (Node, Python, Go…).
- **Services**: Postgres, Redis, RabbitMQ, MongoDB, MySQL… Homebrew services are stopped with `brew services stop`, since launchd would start them again after a kill. Docker containers are matched to their published ports and stopped with `docker stop`.
- **Logs**: a terminal can't read another terminal's output, so logs come from
  - dev servers started with `lsp run` (a copy of their output in `~/.lsp/logs`, kept 7 days),
  - processes writing their output to a file (Homebrew services, launchd jobs),
  - Docker containers (`docker logs -f`).

## Develop

```bash
npm install
npm run dev        # tsx watch
npm test           # vitest
npm run typecheck
npm run build      # tsdown → dist/cli.mjs
```

TypeScript, React 19 and [Ink](https://github.com/vadimdemedes/ink) 8 (Node 22 or later). macOS only for now (`lsof` and `ps` flags).
