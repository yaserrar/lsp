import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";
import { TECH } from "../src/core/known";
import type { Entry } from "../src/core/scan";
import { App } from "../src/ui/App";
import type { Deps } from "../src/ui/deps";

const entry = (port: number, overrides: Partial<Entry> = {}): Entry => ({
  id: `${port}:${port}`,
  port,
  pid: port,
  hosts: ["127.0.0.1"],
  reach: "local",
  kind: "project",
  name: `app${port}`,
  sub: null,
  tech: TECH.node,
  exe: "/opt/homebrew/bin/node",
  args: `node server-${port}.js`,
  cwd: `/Users/me/app${port}`,
  elapsedS: 60,
  cpu: 0.5,
  rssKb: 20_000,
  kill: { tree: null },
  logs: { type: "none", reason: "It writes to a terminal window (ttys001), and lsp can't read another terminal." },
  root: null,
  run: null,
  stale: null,
  ...overrides,
});

const RUN = { pid: 1, cwd: "/Users/me/revo", command: "pnpm dev", argv: ["pnpm", "dev"], log: "/logs/revo.log", startedAt: 0 };
const ENTRIES = [
  entry(3830, {
    name: "revo",
    sub: "apps/web",
    tech: TECH.next,
    root: "/Users/me/revo",
    run: RUN,
    kill: { tree: { root: 1, command: "pnpm dev", pids: [1, 2, 3830] } },
    logs: { type: "file", path: "/logs/revo.log", via: "run" },
  }),
  entry(5433, { kind: "service", name: "PostgreSQL 16", tech: TECH.postgres, kill: { tree: null, formula: "postgresql@16" } }),
  entry(7000, { kind: "system", name: "AirPlay Receiver", tech: TECH.system, reach: "network" }),
];

function fakeDeps(overrides: Partial<Deps> = {}): Deps {
  return {
    scan: vi.fn(async () => ENTRIES),
    urlFor: (e) => `http://localhost:${e.port}`,
    answersHttp: vi.fn(async () => true),
    open: vi.fn(async (url: string) => ({ ok: true, message: `Opened ${url}` })),
    stopProcesses: vi.fn(async () => ({ ok: true, message: "" })),
    stopContainer: vi.fn(async () => ({ ok: true, message: "" })),
    stopBrewService: vi.fn(async (f: string) => ({ ok: true, message: `Stopped ${f} (brew services).` })),
    copy: vi.fn(async (text: string) => ({ ok: true, message: `Copied ${text}` })),
    restart: vi.fn(async () => ({ ok: true, message: "Restarted pnpm dev in the background: l shows its logs." })),
    lanAddress: () => "192.168.1.20",
    qrCode: vi.fn(async () => "█▀▀▀█\n█▄▄▄█"),
    followLogs: vi.fn((_source, onLines) => {
      onLines(["\x1b[32m▲ Next.js 16\x1b[0m", "✓ Ready in 1.2s"]);
      return () => {};
    }),
    home: "/Users/me",
    ...overrides,
  };
}

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const DOWN = "\u001B[B";
const ESC = "\u001B";

async function start(deps = fakeDeps()) {
  const app = render(<App deps={deps} intervalMs={60_000} />);
  await tick();
  return { ...app, deps };
}

describe("the list", () => {
  it("shows projects and services, hides apps and macOS until a", async () => {
    const { lastFrame, stdin } = await start();
    expect(lastFrame()).toContain("3830");
    expect(lastFrame()).toContain("revo › apps/web");
    expect(lastFrame()).toContain("Next.js");
    expect(lastFrame()).toContain("PostgreSQL 16");
    expect(lastFrame()).not.toContain("AirPlay");
    expect(lastFrame()).toContain("+ 1 used by apps and macOS");
    stdin.write("a");
    await tick();
    expect(lastFrame()).toContain("AirPlay Receiver");
  });

  it("filters with /", async () => {
    const { lastFrame, stdin } = await start();
    stdin.write("/");
    await tick();
    stdin.write("post");
    await tick();
    expect(lastFrame()).toContain("PostgreSQL 16");
    expect(lastFrame()).not.toContain("revo");
    stdin.write(ESC);
    await tick();
    expect(lastFrame()).toContain("revo");
  });
});

describe("opening", () => {
  it("opens the selected port in the browser", async () => {
    const { stdin, deps, lastFrame } = await start();
    stdin.write("o");
    await tick();
    expect(deps.open).toHaveBeenCalledWith("http://localhost:3830");
    expect(lastFrame()).toContain("Opened http://localhost:3830");
  });

  it("warns when the port doesn't answer HTTP, opens on a second o", async () => {
    const deps = fakeDeps({ answersHttp: vi.fn(async () => false) });
    const { stdin, lastFrame } = await start(deps);
    stdin.write(DOWN);
    await tick();
    stdin.write("o");
    await tick();
    expect(lastFrame()).toContain("doesn't answer HTTP");
    expect(deps.open).not.toHaveBeenCalled();
    stdin.write("o");
    await tick();
    expect(deps.open).toHaveBeenCalledWith("http://localhost:5433");
  });
});

describe("killing", () => {
  it("stops the whole dev server with y", async () => {
    const { stdin, deps, lastFrame } = await start();
    stdin.write("k");
    await tick();
    expect(lastFrame()).toContain("Stop revo › apps/web on port 3830?");
    expect(lastFrame()).toContain("the whole dev server: pnpm dev and the 2 processes it started");
    stdin.write("y");
    await tick();
    expect(deps.stopProcesses).toHaveBeenCalledWith([1, 2, 3830]);
    expect(lastFrame()).toContain("Stopped revo › apps/web (port 3830).");
  });

  it("stops only the one process with p, and cancels with esc", async () => {
    const { stdin, deps, lastFrame } = await start();
    stdin.write("k");
    await tick();
    stdin.write(ESC);
    await tick();
    expect(lastFrame()).not.toContain("Stop revo");
    stdin.write("k");
    await tick();
    stdin.write("p");
    await tick();
    expect(deps.stopProcesses).toHaveBeenCalledWith([3830]);
  });

  it("stops Homebrew services with brew services", async () => {
    const { stdin, deps, lastFrame } = await start();
    stdin.write(DOWN);
    await tick();
    stdin.write("k");
    await tick();
    expect(lastFrame()).toContain("brew services stop postgresql@16");
    stdin.write("b");
    await tick();
    expect(deps.stopBrewService).toHaveBeenCalledWith("postgresql@16");
  });
});

describe("logs", () => {
  it("shows the logs of a run, and goes back with esc", async () => {
    const { stdin, lastFrame } = await start();
    stdin.write("l");
    await tick();
    expect(lastFrame()).toContain("Logs");
    expect(lastFrame()).toContain("/logs/revo.log (lsp run)");
    expect(lastFrame()).toContain("Ready in 1.2s");
    stdin.write(ESC);
    await tick();
    expect(lastFrame()).toContain("PostgreSQL 16");
  });

  it("explains how to get logs when there are none", async () => {
    const { stdin, lastFrame } = await start();
    stdin.write("/");
    await tick();
    stdin.write("post");
    await tick();
    stdin.write("\r");
    await tick();
    stdin.write("l");
    await tick();
    expect(lastFrame()).toContain("No logs for this one.");
  });
});

const API = entry(4100, {
  name: "revo",
  sub: "apps/api",
  tech: TECH.nest,
  root: "/Users/me/revo",
  reach: "network",
  hosts: ["*"],
  rssKb: 1_500_000,
  stale: "Running for 4 days: still needed?",
  kill: { tree: { root: 7, command: "nest start --watch", pids: [7, 4100] } },
});
const GROUPED = [ENTRIES[0]!, API, ENTRIES[1]!, ENTRIES[2]!];

describe("projects with several ports", () => {
  it("hangs a project's other ports under its first row", async () => {
    const { lastFrame } = await start(fakeDeps({ scan: vi.fn(async () => GROUPED) }));
    expect(lastFrame()).toContain("revo › apps/web");
    expect(lastFrame()).toContain("└ apps/api");
    // One project, however many ports; and the stale one is counted.
    expect(lastFrame()).toContain("4 ports · 1 project · 1 stale");
  });

  it("stops the whole project with g", async () => {
    const deps = fakeDeps({ scan: vi.fn(async () => GROUPED) });
    const { stdin, lastFrame } = await start(deps);
    stdin.write("k");
    await tick();
    expect(lastFrame()).toContain("g  all of revo: ports 3830, 4100");
    stdin.write("g");
    await tick();
    expect(deps.stopProcesses).toHaveBeenCalledWith([1, 2, 3830, 7, 4100]);
    expect(lastFrame()).toContain("Stopped all of revo.");
  });
});

describe("more keys", () => {
  it("restarts lsp run servers with R, and explains for the others", async () => {
    const deps = fakeDeps();
    const { stdin, lastFrame } = await start(deps);
    stdin.write("R");
    await tick();
    expect(deps.restart).toHaveBeenCalledWith(expect.objectContaining({ port: 3830 }));
    expect(lastFrame()).toContain("Restarted pnpm dev");
    stdin.write(DOWN);
    await tick();
    stdin.write("R");
    await tick();
    expect(deps.restart).toHaveBeenCalledTimes(1);
    expect(lastFrame()).toContain("R restarts servers started with lsp run");
  });

  it("copies the address, the network one when other devices can reach it", async () => {
    const deps = fakeDeps({ scan: vi.fn(async () => GROUPED) });
    const { stdin } = await start(deps);
    stdin.write("c");
    await tick();
    expect(deps.copy).toHaveBeenLastCalledWith("http://localhost:3830");
    stdin.write(DOWN);
    await tick();
    stdin.write("c");
    await tick();
    expect(deps.copy).toHaveBeenLastCalledWith("http://192.168.1.20:4100");
  });

  it("shows the network address, memory and staleness of the selected row", async () => {
    const { stdin, lastFrame } = await start(fakeDeps({ scan: vi.fn(async () => GROUPED) }));
    stdin.write(DOWN);
    await tick();
    expect(lastFrame()).toContain("Running for 4 days: still needed?");
    expect(lastFrame()).toContain("Uses 1.4G of memory.");
    expect(lastFrame()).toContain("on your network http://192.168.1.20:4100");
  });

  it("opens the phone view with a QR code, or explains a local-only port", async () => {
    const { stdin, lastFrame } = await start(fakeDeps({ scan: vi.fn(async () => GROUPED) }));
    stdin.write(DOWN);
    await tick();
    stdin.write("n");
    await tick();
    expect(lastFrame()).toContain("On your network");
    expect(lastFrame()).toContain("http://192.168.1.20:4100");
    expect(lastFrame()).toContain("█▀▀▀█");
    stdin.write(ESC);
    await tick();
    stdin.write("\u001B[A");
    await tick();
    stdin.write("n");
    await tick();
    expect(lastFrame()).toContain("Only this Mac can reach port 3830");
  });

  it("sorts by memory with s", async () => {
    const { stdin, lastFrame } = await start(fakeDeps({ scan: vi.fn(async () => GROUPED) }));
    stdin.write("s");
    await tick();
    expect(lastFrame()).toContain("by memory");
    const frame = lastFrame()!;
    expect(frame.indexOf("4100")).toBeLessThan(frame.indexOf("3830"));
  });

  it("lists every key with ?", async () => {
    const { stdin, lastFrame } = await start();
    stdin.write("?");
    await tick();
    expect(lastFrame()).toContain("restart (servers started with lsp run)");
    stdin.write(ESC);
    await tick();
    expect(lastFrame()).toContain("revo › apps/web");
  });
});

describe("fast keys", () => {
  it("moves once per arrow, even when several arrive together (a held key)", async () => {
    const { stdin, lastFrame } = await start(fakeDeps({ scan: vi.fn(async () => GROUPED) }));
    stdin.write("a");
    await tick();
    stdin.write(DOWN + DOWN + DOWN);
    await tick();
    expect(lastFrame()).toMatch(/❯ 7000/);
    stdin.write("\u001B[A\u001B[A");
    await tick();
    expect(lastFrame()).toMatch(/❯ 4100/);
  });

  it("cycles the sort once per s, even when pressed quickly", async () => {
    const { stdin, lastFrame } = await start();
    stdin.write("ss");
    await tick();
    expect(lastFrame()).toContain("by CPU");
  });
});

describe("letters typed together", () => {
  it("treats what follows / as the filter, not as commands", async () => {
    const deps = fakeDeps();
    const { stdin, lastFrame } = await start(deps);
    stdin.write("/post");
    await tick();
    expect(deps.open).not.toHaveBeenCalled();
    expect(lastFrame()).toContain("/post");
    expect(lastFrame()).not.toContain("revo");
  });

  it("stops at a letter that opens another screen", async () => {
    const { stdin, lastFrame } = await start();
    stdin.write("lq");
    await tick();
    // l opened the logs; q was not taken as "quit" by the list.
    expect(lastFrame()).toContain("Logs");
  });
});
