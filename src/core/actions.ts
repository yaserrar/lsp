import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { isLoopback } from "./parse";
import { run } from "./exec";
import type { Entry } from "./scan";

export type Result = { ok: boolean; message: string };

/** The address to open: localhost, unless the server only listens on one specific network address. */
export function urlFor(entry: Pick<Entry, "port" | "hosts">): string {
  const specific = entry.hosts.find((h) => h !== "*" && h !== "0.0.0.0" && h !== "::" && !isLoopback(h));
  const onlySpecific = specific && entry.hosts.every((h) => h === specific);
  const host = onlySpecific ? (specific.includes(":") ? `[${specific}]` : specific) : "localhost";
  return `http://${host}:${entry.port}`;
}

/** Does the port answer HTTP at all (any status)? Databases and the like don't. */
export async function answersHttp(url: string, timeoutMs = 1500): Promise<boolean> {
  try {
    await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    return true;
  } catch {
    return false;
  }
}

export async function openInBrowser(url: string): Promise<Result> {
  try {
    await run("open", [url], { strict: true });
    return { ok: true, message: `Opened ${url}` };
  } catch (error) {
    return { ok: false, message: `Couldn't open ${url}: ${(error as Error).message}` };
  }
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks the processes to stop (SIGTERM), gives them `graceMs` to finish, then
 * forces the ones still running (SIGKILL).
 */
export async function stopProcesses(pids: number[], graceMs = 4000): Promise<Result> {
  const sent: number[] = [];
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM");
      sent.push(pid);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM") return { ok: false, message: `Not allowed to stop process ${pid}: try sudo kill ${pid}.` };
      // ESRCH: already gone.
    }
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline && sent.some(isAlive)) await sleep(100);
  const stubborn = sent.filter(isAlive);
  for (const pid of stubborn) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone in the meantime
    }
  }
  return stubborn.length
    ? { ok: true, message: `Forced ${stubborn.length} process${stubborn.length > 1 ? "es" : ""} that didn't stop in ${graceMs / 1000} s.` }
    : { ok: true, message: "" };
}

export async function stopContainer(name: string): Promise<Result> {
  try {
    await run("docker", ["stop", name], { strict: true, timeout: 30_000 });
    return { ok: true, message: `Stopped container ${name}.` };
  } catch (error) {
    return { ok: false, message: `docker stop ${name} failed: ${(error as Error).message}` };
  }
}

export async function stopBrewService(formula: string): Promise<Result> {
  try {
    await run("brew", ["services", "stop", formula], { strict: true, timeout: 60_000 });
    return { ok: true, message: `Stopped ${formula} (brew services). Start it again with: brew services start ${formula}` };
  } catch (error) {
    return { ok: false, message: `brew services stop ${formula} failed: ${(error as Error).message}` };
  }
}

/** Copies text to the clipboard (pbcopy). */
export function copyToClipboard(text: string): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn("pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", (error) => resolve({ ok: false, message: `Couldn't copy: ${error.message}` }));
    child.on("exit", (code) => resolve(code === 0 ? { ok: true, message: `Copied ${text}` } : { ok: false, message: "Couldn't copy (pbcopy failed)." }));
    child.stdin.end(text);
  });
}

/** This Mac's address on the local network (Wi-Fi or Ethernet), or null. */
export function lanAddress(interfaces = networkInterfaces()): string | null {
  const preferred = ["en0", "en1"];
  const all = Object.entries(interfaces).flatMap(([name, list]) =>
    (list ?? []).filter((i) => i.family === "IPv4" && !i.internal).map((i) => ({ name, address: i.address })),
  );
  // Skip VPN and container bridges when a normal interface exists.
  all.sort((a, b) => {
    const rank = (n: string) => (preferred.includes(n) ? preferred.indexOf(n) : /^(utun|bridge|vmnet|docker)/.test(n) ? 9 : 5);
    return rank(a.name) - rank(b.name);
  });
  return all[0]?.address ?? null;
}

/** The address a phone or another computer on the same network can open, for a port other devices can reach. */
export function networkUrl(entry: Pick<Entry, "port" | "hosts" | "reach">, lan: string | null): string | null {
  if (entry.reach !== "network") return null;
  const specific = entry.hosts.find((h) => h !== "*" && h !== "0.0.0.0" && h !== "::" && !isLoopback(h) && !h.includes(":"));
  const host = specific ?? lan;
  return host ? `http://${host}:${entry.port}` : null;
}

/** A QR code as text (half-block characters), dark modules drawn in the foreground colour. */
export async function qrCode(text: string): Promise<string> {
  const QRCode = await import("qrcode");
  return (await QRCode.toString(text, { type: "utf8", margin: 2, errorCorrectionLevel: "L" })).trimEnd();
}

/**
 * Restarts a server started with `lsp run`: stops it (and everything it started),
 * then runs the same command in the same folder, in the background. Its output
 * goes to a new log in ~/.lsp/logs, which `l` shows.
 */
export async function restartRun(entry: Entry): Promise<Result> {
  const run = entry.run;
  if (!run) return { ok: false, message: "Restart works for servers started with lsp run." };
  if (!run.argv?.length) {
    return { ok: false, message: "This one was started by an older lsp, which didn't keep the exact command: stop it and start it again with lsp run." };
  }
  const pids = [...new Set([run.pid, ...(entry.kill.tree?.pids ?? [entry.pid])])];
  const stopped = await stopProcesses(pids);
  if (!stopped.ok) return stopped;
  // The same lsp that is running now (node dist/cli.mjs, or tsx src/cli.tsx in development).
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "run", ...run.argv], {
    cwd: run.cwd,
    detached: true,
    stdio: "ignore",
    env: process.env,
  });
  child.unref();
  return { ok: true, message: `Restarted ${run.command} in the background: l shows its logs.` };
}
