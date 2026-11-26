import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lanAddress, networkUrl, stopProcesses, urlFor } from "../src/core/actions";
import { formatMemory, formatUptime, tildify, truncate } from "../src/core/format";
import { cleanLine, followFile } from "../src/core/logs";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("stopping", () => {
  it("asks politely first", async () => {
    const child = spawn("sleep", ["30"]);
    const exited = new Promise((r) => child.once("exit", (_code, signal) => r(signal)));
    const result = await stopProcesses([child.pid!], 2000);
    expect(result).toEqual({ ok: true, message: "" });
    expect(await exited).toBe("SIGTERM");
    expect(alive(child.pid!)).toBe(false);
  });

  it("forces a process that ignores SIGTERM", async () => {
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});setInterval(()=>{},1000);console.log('up')"]);
    await new Promise((r) => child.stdout.once("data", r));
    const exited = new Promise((r) => child.once("exit", (_code, signal) => r(signal)));
    const result = await stopProcesses([child.pid!], 500);
    expect(result.message).toMatch(/Forced 1 process/);
    expect(await exited).toBe("SIGKILL");
  });

  it("ignores processes already gone", async () => {
    expect(await stopProcesses([999_999], 100)).toEqual({ ok: true, message: "" });
  });
});

describe("opening", () => {
  it("uses localhost unless the server only listens on one network address", () => {
    expect(urlFor({ port: 3000, hosts: ["*"] })).toBe("http://localhost:3000");
    expect(urlFor({ port: 3000, hosts: ["127.0.0.1", "::1"] })).toBe("http://localhost:3000");
    expect(urlFor({ port: 3000, hosts: ["192.168.1.4"] })).toBe("http://192.168.1.4:3000");
  });
});

describe("network", () => {
  it("finds the Wi-Fi address over VPNs and bridges", () => {
    const nic = (address: string, internal = false) => [{ address, family: "IPv4", internal } as never];
    expect(lanAddress({ lo0: nic("127.0.0.1", true), utun3: nic("10.8.0.2"), en0: nic("192.168.1.20") })).toBe("192.168.1.20");
    expect(lanAddress({ lo0: nic("127.0.0.1", true) })).toBeNull();
  });

  it("gives a network address only to ports other devices can reach", () => {
    expect(networkUrl({ port: 3000, hosts: ["*"], reach: "network" }, "192.168.1.20")).toBe("http://192.168.1.20:3000");
    expect(networkUrl({ port: 3000, hosts: ["10.0.0.5"], reach: "network" }, "192.168.1.20")).toBe("http://10.0.0.5:3000");
    expect(networkUrl({ port: 3000, hosts: ["127.0.0.1"], reach: "local" }, "192.168.1.20")).toBeNull();
  });
});

describe("logs", () => {
  it("keeps colours, drops cursor moves, keeps the last redraw of a progress line", () => {
    expect(cleanLine("\x1b[32mready\x1b[0m")).toBe("\x1b[32mready\x1b[0m");
    expect(cleanLine("\x1b[2K\x1b[1Gbuilding 10%\rbuilding 100%")).toBe("building 100%");
    expect(cleanLine("\x1b]0;title\x07done\r")).toBe("done");
  });

  it("follows a growing file", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "lsp-logs-")), "app.log");
    writeFileSync(path, "one\ntwo\n");
    const lines: string[] = [];
    const stop = followFile(path, (l) => lines.push(...l), () => {}, 20);
    await new Promise((r) => setTimeout(r, 60));
    appendFileSync(path, "three\nfo");
    await new Promise((r) => setTimeout(r, 60));
    appendFileSync(path, "ur\n");
    await new Promise((r) => setTimeout(r, 60));
    stop();
    expect(lines).toEqual(["one", "two", "three", "four"]);
  });
});

describe("formatting", () => {
  it("shortens", () => {
    expect(formatUptime(93_784)).toBe("1d 2h");
    expect(formatUptime(3720)).toBe("1h 2m");
    expect(formatUptime(9)).toBe("9s");
    expect(formatMemory(512)).toBe("512K");
    expect(formatMemory(215_040)).toBe("210M");
    expect(formatMemory(1_468_006)).toBe("1.4G");
    expect(tildify("/Users/me/code", "/Users/me")).toBe("~/code");
    expect(truncate("abcdef", 4)).toBe("abc…");
  });
});
