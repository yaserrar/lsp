


import { describe, expect, it } from "vitest";
import type { Proc } from "../src/core/parse";
import { buildEntries, type Entry, type ScanInput, sortEntries } from "../src/core/scan";

const UID = 501;
const proc = (pid: number, ppid: number, exe: string, args = exe, extra: Partial<Proc> = {}): Proc => ({
  pid,
  ppid,
  pgid: pid,
  uid: UID,
  elapsedS: 60,
  cpu: 0,
  rssKb: 1024,
  exe,
  args,
  ...extra,
});


function input(overrides: Partial<ScanInput> = {}): ScanInput {
  return {
    listeners: [],
    procs: new Map(),
    files: new Map(),
    containers: new Map(),
    runs: new Map(),
    self: 99_999,
    uid: UID,
    ...overrides,
  };
}

const procs = (...list: Proc[]) => new Map(list.map((p) => [p.pid, p]));

describe("building rows", () => {
  it("merges a port's addresses and says who can reach it", () => {
    const entries = buildEntries(
      input({
        listeners: [
          { pid: 10, command: "postgres", host: "127.0.0.1", port: 5433 },
          { pid: 10, command: "postgres", host: "::1", port: 5433 },
          { pid: 20, command: "ControlCe", host: "*", port: 7000 },
        ],
        procs: procs(
          proc(10, 1, "/opt/homebrew/Cellar/postgresql@16/16.14/bin/postgres"),
          proc(20, 1, "/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter"),
        ),
      }),
    );
    expect(entries.map((e) => [e.port, e.kind, e.name, e.reach, e.hosts.length])).toEqual([
      [5433, "service", "PostgreSQL 16", "local", 2],
      [7000, "system", "AirPlay Receiver", "network", 1],
    ]);
    expect(entries[0]!.kill).toEqual({ tree: null, formula: "postgresql@16" });
  });

  it("stops a dev server as a whole: from the first process under the shell, down", () => {
    const entries = buildEntries(
      input({
        listeners: [{ pid: 40, command: "node", host: "*", port: 3000 }],
        procs: procs(
          proc(1, 0, "/sbin/launchd"),
          proc(10, 1, "/bin/zsh"),
          proc(20, 10, "/opt/homebrew/bin/node", "npm run dev"),
          proc(30, 20, "/opt/homebrew/bin/node", "node next dev"),
          proc(40, 30, "/opt/homebrew/bin/node", "next-server (v16.4.0)"),
          proc(41, 30, "/opt/homebrew/bin/node", "node worker.js"),
          proc(50, 10, "/opt/homebrew/bin/node", "something else in the same shell"),
        ),
      }),
    );
    expect(entries[0]!.kill.tree).toEqual({ root: 20, command: "npm run dev", pids: [20, 30, 40, 41] });
    expect(entries[0]!.tech.name).toBe("Next.js");
  });

  it("never offers to stop lsp itself or what started it", () => {
    const entries = buildEntries(
      input({
        self: 31,
        listeners: [{ pid: 40, command: "node", host: "*", port: 3000 }],
        procs: procs(
          proc(10, 1, "/bin/zsh"),
          proc(20, 10, "/opt/homebrew/bin/node", "npm run dev"),
          proc(30, 20, "/opt/homebrew/bin/node", "node next dev"),
          proc(31, 30, "/opt/homebrew/bin/node", "lsp"),
          proc(40, 30, "/opt/homebrew/bin/node", "next-server"),
        ),
      }),
    );
    expect(entries[0]!.kill.tree).toBeNull();
  });

  it("refuses other users' processes and stops containers with docker", () => {
    const entries = buildEntries(
      input({
        listeners: [
          { pid: 60, command: "httpd", host: "*", port: 80 },
          { pid: 70, command: "com.docke", host: "*", port: 5432 },
        ],
        procs: procs(proc(60, 1, "/usr/sbin/httpd", "httpd", { uid: 0 }), proc(70, 1, "/Applications/Docker.app/Contents/MacOS/com.docker.backend")),
        containers: new Map([[5432, { id: "a1", name: "db", image: "postgres:16" }]]),
      }),
    );
    const byPort = new Map(entries.map((e) => [e.port, e]));
    expect(byPort.get(80)!.kill.blocked).toMatch(/sudo kill 60/);
    expect(byPort.get(5432)).toMatchObject({ kind: "service", name: "db", sub: "postgres:16", kill: { container: "db" }, logs: { type: "docker", container: "db" } });
    expect(byPort.get(5432)!.tech.name).toBe("PostgreSQL");
  });

  it("finds logs: lsp run first, then an output file, else says why not", () => {
    const entries = buildEntries(
      input({
        listeners: [
          { pid: 40, command: "node", host: "*", port: 3000 },
          { pid: 50, command: "node", host: "*", port: 4000 },
          { pid: 60, command: "node", host: "*", port: 5000 },
        ],
        procs: procs(
          proc(10, 1, "/bin/zsh"),
          proc(30, 10, "/opt/homebrew/bin/node", "npm run dev"),
          proc(40, 30, "/opt/homebrew/bin/node", "next-server"),
          proc(50, 1, "/opt/homebrew/bin/node", "node api.js"),
          proc(60, 10, "/opt/homebrew/bin/node", "node other.js"),
        ),
        runs: new Map([[30, { pid: 30, cwd: "/x", command: "npm run dev", argv: ["npm", "run", "dev"], log: "/logs/x.log", startedAt: 0 }]]),
        files: new Map([
          [50, { stdout: { type: "REG", path: "/var/log/api.log" } }],
          [60, { stdout: { type: "CHR", path: "/dev/ttys004" } }],
        ]),
      }),
    );
    const logs = new Map(entries.map((e) => [e.port, e.logs]));
    expect(logs.get(3000)).toEqual({ type: "file", path: "/logs/x.log", via: "run" });
    expect(logs.get(4000)).toEqual({ type: "file", path: "/var/log/api.log", via: "output" });
    expect(logs.get(5000)).toMatchObject({ type: "none", reason: expect.stringContaining("ttys004") });
    expect(entries.find((e) => e.port === 3000)!.run?.command).toBe("npm run dev");
  });

  it("marks dev servers running for days, or whose folder is gone, as stale", () => {
    const entries = buildEntries(
      input({
        listeners: [
          { pid: 40, command: "node", host: "*", port: 3000 },
          { pid: 50, command: "node", host: "*", port: 4000 },
          { pid: 60, command: "node", host: "*", port: 5000 },
        ],
        procs: procs(
          proc(40, 1, "/opt/homebrew/bin/node", "node a.js", { elapsedS: 5 * 86_400 }),
          proc(50, 1, "/opt/homebrew/bin/node", "node b.js"),
          proc(60, 1, "/opt/homebrew/bin/node", "node c.js"),
        ),
        files: new Map([
          [50, { cwd: "/definitely/not/here" }],
          [60, { cwd: "/tmp" }],
        ]),
      }),
    );
    const stale = new Map(entries.map((e) => [e.port, e.stale]));
    expect(stale.get(3000)).toBe("Running for 5 days: still needed?");
    expect(stale.get(4000)).toBe("Its folder no longer exists.");
    expect(stale.get(5000)).toBeNull();
  });
});

describe("sorting", () => {
  it("keeps a project's ports together, projects in order of their lowest port", () => {
    const e = (port: number, root: string | null, kind: Entry["kind"] = "project") => ({ port, root, kind }) as Entry;
    const sorted = sortEntries([e(5433, null, "service"), e(4100, "/revo"), e(3000, "/shop"), e(3830, "/revo"), e(5173, "/shop"), e(4000, null, "other")]);
    expect(sorted.map((x) => x.port)).toEqual([3000, 5173, 3830, 4100, 5433, 4000]);
  });
});
