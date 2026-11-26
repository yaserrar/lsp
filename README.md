<div align="center">

# lsp

**Every port in use on your Mac, and what's behind it.**

See which project holds each port, open it, stop it, restart it or read its logs, without leaving the terminal.

![lsp listing Dropwave, Ticket2PR, the portfolio, Revo and Chatwave, with PostgreSQL and Redis](docs/screenshot.png)

</div>

---

## Why

`Error: listen EADDRINUSE: address already in use :::3000`. Which project is on port 3000? Is the dev server from yesterday still running? Which of the six `node` processes is eating 2 GB?

`lsp` answers in one screen: every listening port, named after its project and framework, with one key to open, stop or restart it.

## Features

| | |
| --- | --- |
| 🗂️ **Knows your projects** | Each port is named after its repository and folder (`revo › apps/web`). A project's ports are grouped together. |
| 🏷️ **Knows the stack** | Close to 50 frameworks and services: Next.js, Vite, NestJS, Astro, Django, FastAPI, Rails, PostgreSQL, Redis, RabbitMQ, MongoDB, Docker… |
| 🌐 **Open it anywhere** | `o` opens it in the browser. `n` shows the address for your phone, with a QR code to scan. |
| 🛑 **Stops it properly** | The whole dev server (`npm run dev` and everything it started), one process, or every port of the project. Homebrew services through `brew services`, containers through `docker stop`. |
| 🔁 **Restarts it** | `R` stops a server, waits for the port to be free, and starts the same command again. |
| 📜 **Shows its logs** | Live, scrollable logs for servers started with `lsp run`, Homebrew services and Docker containers. |
| ⚠️ **Spots trouble** | Dev servers forgotten for days, folders that no longer exist, memory over 1 GB. |
| 🧹 **Stays out of the way** | Your projects first; VS Code, Figma, AirPlay and other apps hidden until you press `a`. |

## Install

Needs macOS and Node 22 or later.

```bash
npm install -g @yaserrar/lsp
```

Then type `lsp` in any folder. To try it without installing: `npx @yaserrar/lsp`.

<details>
<summary>From the source</summary>

```bash
git clone https://github.com/yaserrar/lsp.git && cd lsp
npm install
npm run build
npm link        # sudo npm link if your global npm folder belongs to root
```

</details>

## Use

```bash
lsp                    # the live list, refreshed every 2 seconds
lsp 3000               # what's on port 3000, and stop it (asks first)
lsp 3000 --kill        # stop it without asking
lsp list               # print the list once (--all for everything, --json for JSON)
lsp run npm run dev    # start a dev server through lsp: logs in the list, and R restarts it
```

### Keys

| Key | |
| --- | --- |
| `↑` `↓` &nbsp; `PgUp` `PgDn` &nbsp; `Home` `End` | Move |
| `o` &nbsp; `Enter` | Open in the browser (warns first if the port doesn't answer HTTP) |
| `c` | Copy the address |
| `n` | Open it on your phone: network address and QR code |
| `k` | Stop it: `y` the whole dev server · `p` only this process · `g` the whole project |
| `R` | Restart (servers started with `lsp run`) |
| `l` | Logs |
| `s` | Sort by port, memory, CPU or uptime |
| `/` | Filter by port, project, framework or command |
| `a` | Show apps and macOS's own ports too |
| `r` | Refresh now |
| `?` | All keys |
| `q` &nbsp; `Esc` | Quit |

### Colours

| | |
| --- | --- |
| <code>●</code> | The framework or service |
| Yellow **network** | Other devices on your network can reach this port |
| Yellow uptime | A dev server running for more than 3 days, or whose folder is gone |
| Yellow / red memory | Over 1 GB / over 2 GB |

## Logs and `lsp run`

A terminal can't read another terminal's output, so for a server started in another window lsp has nothing to show. Start it through lsp instead:

```bash
cd ~/code/my-app
lsp run npm run dev
```

Its output still appears in that terminal as usual. lsp also keeps a copy in `~/.lsp/logs` (kept for 7 days) and remembers the exact command, so the list can show its logs (`l`) and restart it (`R`).

Homebrew services, launchd jobs and Docker containers have logs without `lsp run`.

## How it works

| What | Where it comes from |
| --- | --- |
| Ports | `lsof -iTCP -sTCP:LISTEN` |
| Processes | `ps`: parent, uptime, CPU, memory, command line |
| Project | The process's folder, up to the nearest `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`…, named after its git repository |
| Framework | The command line first (`next-server`, `vite`, `storybook`…), then the project's dependencies, then the runtime (Node, Python, Go…) |
| Containers | `docker ps`, matched by published port |
| Network address | Your Wi-Fi or Ethernet address, for ports listening on every address |

Nothing leaves your Mac, and lsp never stops itself or the terminal it runs in.

## Develop

```bash
npm install
npm run dev          # run with tsx, restarting on every change
npm test             # Vitest
npm run typecheck
npm run build        # tsdown → dist/cli.mjs
```

Built with TypeScript, React 19 and [Ink](https://github.com/vadimdemedes/ink) 8.

```
src/
  cli.tsx        commands: lsp, lsp list, lsp <port>, lsp run
  core/          reading ports and processes, recognising projects, stopping, logs
  ui/            the live screen: table, stop prompt, logs, phone view, help
test/            parsers, recognition, real processes stopped and logs followed, the screen
```

## Limits

- macOS only for now: the `lsof` and `ps` flags are macOS's.
- TCP ports only: no UDP.
- Restart works for servers started with `lsp run`, since only then does lsp know the exact command.
