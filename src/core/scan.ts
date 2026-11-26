import { existsSync } from "node:fs";
import { basename } from "node:path";
import { type Container, dockerPorts, techFromImage } from "./docker";
import { run } from "./exec";
import {
  appName,
  isDockerProxy,
  isShellOrTerminal,
  knownService,
  systemName,
  TECH,
  type Tech,
  techFromCommand,
  techFromDependencies,
  techFromRuntime,
} from "./known";
import { isLoopback, type Listener, parseListeners, parseProcesses, parseProcessFiles, type Proc, type ProcessFiles } from "./parse";
import { findProject, pathsInArgs } from "./projects";
import { readRuns, type RunRecord } from "./runs";

/** Your projects and services are shown; apps and macOS's own listeners only on demand. */
export type Kind = "project" | "service" | "other" | "app" | "system";
export const KIND_ORDER: Kind[] = ["project", "service", "other", "app", "system"];
export const HIDDEN_KINDS: Kind[] = ["app", "system"];

export type LogSource =
  | { type: "docker"; container: string }
  | { type: "file"; path: string; via: "run" | "output" }
  | { type: "none"; reason: string };

export type KillPlan = {
  /** The whole dev server: the topmost process started with it, and everything under it. */
  tree: { root: number; command: string; pids: number[] } | null;
  /** A container: `docker stop`. */
  container?: string;
  /** A Homebrew service: launchd starts it again after a kill, `brew services stop` doesn't. */
  formula?: string;
  /** Why lsp can't stop it at all. */
  blocked?: string;
};

export type Entry = {
  /** pid:port, stable across refreshes. */
  id: string;
  port: number;
  pid: number;
  hosts: string[];
  /** "local": only this Mac can connect; "network": other devices too. */
  reach: "local" | "network";
  kind: Kind;
  name: string;
  /** "apps/web" inside a repository, a container's image… */
  sub: string | null;
  tech: Tech;
  exe: string;
  args: string;
  cwd: string | null;
  elapsedS: number;
  cpu: number;
  rssKb: number;
  kill: KillPlan;
  logs: LogSource;
  /** The repository or project folder: rows with the same root are one project. */
  root: string | null;
  /** Set when the server was started with `lsp run`: what restart runs again. */
  run: RunRecord | null;
  /** Why this dev server looks forgotten (running for days, folder deleted), or null. */
  stale: string | null;
};

/** A dev server running longer than this is probably forgotten. */
export const STALE_AFTER_S = 3 * 86_400;

const PS_STATS = ["-A", "-o", "pid=,ppid=,pgid=,uid=,etime=,%cpu=,rss=,comm="];
const PS_ARGS = ["-A", "-o", "pid=,args="];

/** Every listening TCP port on this Mac, with what's behind it. */
export async function scan(): Promise<Entry[]> {
  const [lsofText, stats, commands] = await Promise.all([
    run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpcn"]),
    run("ps", PS_STATS),
    run("ps", PS_ARGS),
  ]);
  const listeners = parseListeners(lsofText);
  if (!listeners.length) return [];
  const procs = parseProcesses(stats, commands);
  const pids = [...new Set(listeners.map((l) => l.pid))];
  const needsDocker = pids.some((pid) => isDockerProxy(procs.get(pid)?.exe ?? ""));
  const [filesText, containers] = await Promise.all([
    run("lsof", ["-a", "-p", pids.join(","), "-d", "cwd,1,2", "-Fpftn"]),
    needsDocker ? dockerPorts() : Promise.resolve(new Map<number, Container>()),
  ]);
  return buildEntries({
    listeners,
    procs,
    files: parseProcessFiles(filesText),
    containers,
    runs: readRuns(),
    self: process.pid,
    uid: process.getuid?.() ?? -1,
  });
}

export type ScanInput = {
  listeners: Listener[];
  procs: Map<number, Proc>;
  files: Map<number, ProcessFiles>;
  containers: Map<number, Container>;
  runs: Map<number, RunRecord>;
  /** lsp's own pid, never stopped. */
  self: number;
  /** The user's uid: other users' processes can't be stopped. */
  uid: number;
};

/** Pure: turns the raw tables into rows (sorted: projects first, then by port). */
export function buildEntries(input: ScanInput): Entry[] {
  const { listeners, procs } = input;
  const grouped = new Map<string, { pid: number; port: number; hosts: Set<string>; command: string }>();
  for (const l of listeners) {
    const id = `${l.pid}:${l.port}`;
    const group = grouped.get(id) ?? { pid: l.pid, port: l.port, hosts: new Set<string>(), command: l.command };
    group.hosts.add(l.host);
    grouped.set(id, group);
  }

  const children = new Map<number, number[]>();
  for (const p of procs.values()) {
    const list = children.get(p.ppid);
    if (list) list.push(p.pid);
    else children.set(p.ppid, [p.pid]);
  }

  const entries: Entry[] = [];
  for (const [id, { pid, port, hosts, command }] of grouped) {
    const proc: Proc = procs.get(pid) ?? {
      pid,
      ppid: 0,
      pgid: pid,
      uid: -1,
      elapsedS: 0,
      cpu: 0,
      rssKb: 0,
      exe: command,
      args: command,
    };
    const files = input.files.get(pid) ?? {};
    const cwd = files.cwd && files.cwd !== "/" ? files.cwd : null;
    const container = isDockerProxy(proc.exe) ? input.containers.get(port) : undefined;
    const who = identify(proc, cwd, container);
    const hostList = [...hosts];
    entries.push({
      id,
      port,
      pid,
      hosts: hostList,
      reach: hostList.every(isLoopback) ? "local" : "network",
      ...who,
      exe: proc.exe,
      args: proc.args,
      cwd,
      elapsedS: proc.elapsedS,
      cpu: proc.cpu,
      rssKb: proc.rssKb,
      kill: killPlan(proc, who.kind, container, who.formula, input, children),
      logs: logSource(proc, files, container, input),
      root: who.root ?? null,
      run: findRun(proc.pid, input),
      stale: staleness(who.kind, cwd, proc.elapsedS),
    });
  }
  return sortEntries(entries);
}

/**
 * Projects first, then services, then the rest; a project's ports stay together
 * (projects in order of their lowest port), the rest by port.
 */
export function sortEntries(entries: Entry[]): Entry[] {
  const lowest = new Map<string, number>();
  for (const e of entries) {
    if (e.root) lowest.set(e.root, Math.min(lowest.get(e.root) ?? Infinity, e.port));
  }
  const group = (e: Entry) => (e.root ? lowest.get(e.root)! : e.port);
  return entries.sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      group(a) - group(b) ||
      (a.root ?? "").localeCompare(b.root ?? "") ||
      a.port - b.port,
  );
}

function staleness(kind: Kind, cwd: string | null, elapsedS: number): string | null {
  if (kind !== "project" && kind !== "other") return null;
  if (cwd && !existsSync(cwd)) return "Its folder no longer exists.";
  if (elapsedS > STALE_AFTER_S) return `Running for ${Math.floor(elapsedS / 86_400)} days: still needed?`;
  return null;
}

/** The `lsp run` this process was started by, if any. */
function findRun(pid: number, input: ScanInput): RunRecord | null {
  for (const p of ancestors(pid, input.procs)) {
    const run = input.runs.get(p);
    if (run) return run;
  }
  return null;
}

type Identity = { kind: Kind; name: string; sub: string | null; tech: Tech; formula?: string; root?: string };

function identify(proc: Proc, cwd: string | null, container: Container | undefined): Identity {
  if (container) return { kind: "service", name: container.name, sub: container.image, tech: TECH[techFromImage(container.image)] };
  if (isDockerProxy(proc.exe)) return { kind: "service", name: "Docker", sub: "port published by Docker", tech: TECH.docker };

  const service = knownService(proc.exe, proc.args);
  if (service) return { kind: "service", name: service.name, sub: null, tech: TECH[service.tech], formula: service.formula };

  const system = systemName(proc.exe);
  if (system) return { kind: "system", name: system, sub: null, tech: TECH.system };

  // A language runtime is yours even when it lives in a bundle (Xcode's Python.app, Electron in node_modules).
  const runtime = techFromRuntime(proc.exe);
  if (!runtime && !proc.exe.includes("/node_modules/")) {
    const app = appName(proc.exe);
    if (app) return { kind: "app", name: app, sub: null, tech: TECH.app };
  }

  const project = findProject([cwd ?? undefined, ...pathsInArgs(proc.args)]);
  if (project) {
    // package.json says what a JavaScript server is; a Python server in the same folder is still Python.
    const javascript = !runtime || runtime === "node" || runtime === "bun" || runtime === "deno";
    const key = techFromCommand(proc.args) ?? (javascript ? techFromDependencies(project.deps) : null) ?? runtime;
    return { kind: "project", name: project.name, sub: project.sub, tech: key ? TECH[key] : TECH.unknown, root: project.root };
  }
  const key = techFromCommand(proc.args) ?? runtime;
  return {
    kind: "other",
    name: cwd && runtime ? basename(cwd) : basename(proc.exe),
    sub: null,
    tech: key ? TECH[key] : TECH.unknown,
  };
}

/** The pids from `pid` up to the first process with no parent. */
function ancestors(pid: number, procs: Map<number, Proc>): number[] {
  const chain: number[] = [];
  const seen = new Set<number>();
  for (let p = procs.get(pid); p && p.pid > 1 && !seen.has(p.pid); p = procs.get(p.ppid)) {
    seen.add(p.pid);
    chain.push(p.pid);
  }
  return chain;
}

function killPlan(
  proc: Proc,
  kind: Kind,
  container: Container | undefined,
  formula: string | undefined,
  input: ScanInput,
  children: Map<number, number[]>,
): KillPlan {
  if (container) return { tree: null, container: container.name };
  if (input.uid >= 0 && proc.uid >= 0 && proc.uid !== input.uid) {
    return { tree: null, blocked: `It belongs to another user${proc.uid === 0 ? " (root)" : ""}: stop it with sudo kill ${proc.pid}.` };
  }
  const plan: KillPlan = { tree: null, ...(formula && proc.ppid === 1 ? { formula } : {}) };
  if (kind !== "project" && kind !== "other") return plan;

  // Climb to the process that started the dev server (npm run dev, pnpm dev…), stopping at the shell or app that started it.
  const protectedPids = new Set(ancestors(input.self, input.procs));
  let root = proc;
  for (let parent = input.procs.get(root.ppid); parent; parent = input.procs.get(root.ppid)) {
    if (parent.pid <= 1 || parent.uid !== proc.uid || isShellOrTerminal(parent.exe) || protectedPids.has(parent.pid)) break;
    root = parent;
  }
  const pids: number[] = [];
  const queue = [root.pid];
  while (queue.length) {
    const pid = queue.shift()!;
    if (protectedPids.has(pid) || pids.includes(pid)) continue;
    pids.push(pid);
    queue.push(...(children.get(pid) ?? []));
  }
  if (pids.length > 1) plan.tree = { root: root.pid, command: root.args, pids };
  return plan;
}

function logSource(proc: Proc, files: ProcessFiles, container: Container | undefined, input: ScanInput): LogSource {
  if (container) return { type: "docker", container: container.name };
  const run = findRun(proc.pid, input);
  if (run) return { type: "file", path: run.log, via: "run" };
  for (const out of [files.stdout, files.stderr]) {
    if (out?.type === "REG" && out.path) return { type: "file", path: out.path, via: "output" };
  }
  const out = files.stdout;
  if (out?.type === "CHR" && out.path.startsWith("/dev/tty")) {
    return { type: "none", reason: `It writes to a terminal window (${out.path.slice(5)}), and lsp can't read another terminal.` };
  }
  if (out?.path === "/dev/null") return { type: "none", reason: "It throws its output away (/dev/null)." };
  const parent = input.procs.get(proc.ppid);
  if (out && parent && parent.pid > 1) {
    return { type: "none", reason: `Its output goes to the program that started it (${appName(parent.exe) ?? basename(parent.exe)}).` };
  }
  return { type: "none", reason: "lsp can't see where its output goes." };
}
