import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

/**
 * `lsp run <command>` starts a dev server through lsp: its output still shows
 * in the terminal, and is also written to ~/.lsp/logs, so the list can show
 * its logs. Each run is registered in ~/.lsp/runs/<pid>.json while it lives.
 */
export const LSP_HOME = process.env.LSP_HOME || join(homedir(), ".lsp");
const RUNS = () => join(LSP_HOME, "runs");
const LOGS = () => join(LSP_HOME, "logs");
const KEEP_LOGS_MS = 7 * 24 * 3600 * 1000;

export type RunRecord = {
  pid: number;
  cwd: string;
  /** The command as typed, for display. */
  command: string;
  /** The command's words, to start it again exactly (restart). Missing in runs started by an older lsp. */
  argv?: string[];
  log: string;
  startedAt: number;
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** Runs still going, by pid (stale records are deleted). */
export function readRuns(): Map<number, RunRecord> {
  const runs = new Map<number, RunRecord>();
  let names: string[] = [];
  try {
    names = readdirSync(RUNS());
  } catch {
    return runs;
  }
  for (const name of names) {
    const path = join(RUNS(), name);
    try {
      const record = JSON.parse(readFileSync(path, "utf8")) as RunRecord;
      if (alive(record.pid)) runs.set(record.pid, record);
      else rmSync(path, { force: true });
    } catch {
      rmSync(path, { force: true });
    }
  }
  return runs;
}

function pruneLogs() {
  try {
    for (const name of readdirSync(LOGS())) {
      const path = join(LOGS(), name);
      if (Date.now() - statSync(path).mtimeMs > KEEP_LOGS_MS) rmSync(path, { force: true });
    }
  } catch {
    // nothing to prune
  }
}

/** Runs a command like the shell would, keeping a copy of its output. Resolves with its exit code. */
export function runCommand(argv: string[]): Promise<number> {
  mkdirSync(RUNS(), { recursive: true });
  mkdirSync(LOGS(), { recursive: true });
  pruneLogs();

  const cwd = process.cwd();
  const command = argv.join(" ");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const log = join(LOGS(), `${basename(cwd)}-${stamp}.log`);
  const file = createWriteStream(log, { flags: "a" });

  // One quoted argument ("npm run dev") goes through the shell; separate words don't need it.
  const useShell = argv.length === 1 && /\s/.test(argv[0]!);
  const child = spawn(argv[0]!, useShell ? [] : argv.slice(1), {
    cwd,
    shell: useShell,
    stdio: ["inherit", "pipe", "pipe"],
    // Output goes through a pipe, which makes most tools drop their colours.
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? "1" },
  });

  const record = join(RUNS(), `${child.pid}.json`);
  if (child.pid) {
    writeFileSync(record, JSON.stringify({ pid: child.pid, cwd, command, argv, log, startedAt: Date.now() } satisfies RunRecord));
  }
  child.stdout.on("data", (chunk: Buffer) => {
    process.stdout.write(chunk);
    file.write(chunk);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
    file.write(chunk);
  });

  // Ctrl+C reaches the child straight from the terminal; other signals are passed on.
  process.on("SIGINT", () => {});
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));

  return new Promise((resolve) => {
    const finish = (code: number) => {
      rmSync(record, { force: true });
      file.end(() => resolve(code));
    };
    child.on("error", (error) => {
      process.stderr.write(`lsp run: ${error.message}\n`);
      finish(127);
    });
    child.on("exit", (code, signal) => finish(code ?? (signal ? 128 : 1)));
  });
}
