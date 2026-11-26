#!/usr/bin/env node
import { render } from "ink";
import { homedir } from "node:os";
import pkg from "../package.json" with { type: "json" };
import { createInterface } from "node:readline/promises";
import { networkUrl, lanAddress, stopBrewService, stopContainer, stopProcesses } from "./core/actions";
import { formatMemory, formatUptime, tildify } from "./core/format";
import { runCommand } from "./core/runs";
import { HIDDEN_KINDS, scan } from "./core/scan";
import { App } from "./ui/App";
import { realDeps } from "./ui/deps";
import { type KillChoice, killChoices } from "./ui/KillPrompt";

const HELP = `lsp ${pkg.version}: every port in use on this Mac, and what's behind it.

Usage
  lsp                  the live list (↑↓ move, o open, k kill, R restart, l logs, n phone, ? all keys)
  lsp list [--all]     print the list once (--json for JSON)
  lsp <port> [--kill]  what's on that port, and stop it (asks first, unless --kill)
                       e.g. lsp 3000 when "port 3000 is already in use"
  lsp run <command>    start a dev server through lsp, so its logs show in the list
                       and it can be restarted (R). e.g. lsp run npm run dev

Options
  -h, --help           this help
  -v, --version        the version
`;

async function list(args: string[]) {
  const all = args.includes("--all") || args.includes("-a");
  const entries = (await scan()).filter((e) => all || !HIDDEN_KINDS.includes(e.kind));
  if (args.includes("--json")) {
    console.log(JSON.stringify(entries, null, 2));
    return;
  }
  if (!entries.length) {
    console.log("Nothing is listening on any port.");
    return;
  }
  const home = homedir();
  const rows = entries.map((e) => [
    String(e.port),
    `${e.name}${e.sub ? ` › ${e.sub}` : ""}`,
    e.tech.name,
    String(e.pid),
    formatUptime(e.elapsedS),
    formatMemory(e.rssKb),
    e.reach,
    e.cwd ? tildify(e.cwd, home) : "",
  ]);
  const head = ["PORT", "PROJECT", "FRAMEWORK", "PID", "UP", "MEM", "REACH", "FOLDER"];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  for (const row of [head, ...rows]) console.log(row.map((c, i) => c.padEnd(widths[i]!)).join("  ").trimEnd());
}

/** `lsp 3000`: what's on the port; stop it after asking (or straight away with --kill). */
async function port(port: number, args: string[]) {
  const all = await scan();
  const here = all.filter((e) => e.port === port);
  if (!here.length) {
    console.log(`Nothing is listening on port ${port}.`);
    return;
  }
  const home = homedir();
  const lan = lanAddress();
  for (const e of here) {
    const network = networkUrl(e, lan);
    console.log(`Port ${port}: ${e.name}${e.sub ? ` › ${e.sub}` : ""} (${e.tech.name})`);
    console.log(`  pid ${e.pid} · up ${formatUptime(e.elapsedS)} · ${formatMemory(e.rssKb)} · ${network ? `also on your network: ${network}` : "only this Mac"}`);
    console.log(`  ${e.args}`);
    if (e.cwd) console.log(`  ${tildify(e.cwd, home)}`);
    if (e.stale) console.log(`  ${e.stale}`);
  }

  const entry = here[0]!;
  if (entry.kill.blocked) {
    console.log(`\n${entry.kill.blocked}`);
    return;
  }
  const project = entry.root ? all.filter((e) => e.root === entry.root) : [entry];
  const choices = killChoices(entry, project);
  let choice: KillChoice | undefined = args.includes("--kill") || args.includes("-k") ? (choices.find((c) => c.key === "b") ?? choices.find((c) => c.key === "y")) : undefined;
  if (!choice) {
    if (args.includes("--kill") || args.includes("-k") || !process.stdin.isTTY) return;
    console.log("\nStop it?");
    for (const c of choices) console.log(`  ${c.key}  ${c.label}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question(`  n  no\n\nChoose [${choices.map((c) => c.key).join("/")}/n]: `)).trim().toLowerCase();
    rl.close();
    choice = choices.find((c) => c.key === answer);
    if (!choice) return;
  }
  const { action } = choice;
  const result =
    action.type === "container"
      ? await stopContainer(action.name)
      : action.type === "brew"
        ? await stopBrewService(action.formula)
        : await stopProcesses(action.pids);
  if (!result.ok) {
    console.error(result.message);
    process.exitCode = 1;
    return;
  }
  console.log(result.message || `Stopped. Port ${port} is free.`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "-h" || command === "--help" || command === "help") return void process.stdout.write(HELP);
  if (command === "-v" || command === "--version") return void console.log(pkg.version);
  if (command === "run") {
    if (!rest.length) {
      process.stderr.write("lsp run needs a command, e.g. lsp run npm run dev\n");
      process.exitCode = 2;
      return;
    }
    process.exitCode = await runCommand(rest[0] === "--" ? rest.slice(1) : rest);
    return;
  }
  if (command === "list" || command === "ls") return list(rest);
  if (command && /^\d{1,5}$/.test(command)) return port(Number(command), rest);
  if (command && command.startsWith("-") && command !== "--all" && command !== "-a") {
    process.stderr.write(`Unknown option ${command}\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  if (command && !command.startsWith("-")) {
    process.stderr.write(`Unknown command ${command}\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  // Not a terminal (piped, redirected): print the list instead of the live screen.
  if (!process.stdout.isTTY || !process.stdin.isTTY) return list(command ? [command, ...rest] : []);

    // incrementalRendering: redraw only the lines that changed, instead of erasing
  // and redrawing the whole screen on every keypress (which flickers).
  const app = render(<App deps={realDeps(homedir())} />, { alternateScreen: true, incrementalRendering: true });
  await app.waitUntilExit();
}

main().catch((error: unknown) => {
  process.stderr.write(`lsp: ${(error as Error).message}\n`);
  process.exitCode = 1;
});
