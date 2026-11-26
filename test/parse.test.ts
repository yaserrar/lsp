import { describe, expect, it } from "vitest";
import { isLoopback, parseAddress, parseElapsed, parseListeners, parseProcesses, parseProcessFiles } from "../src/core/parse";

describe("lsof", () => {
  it("reads listeners, one per address, IPv6 included", () => {
    const text = ["p545", "crapportd", "f10", "n*:52734", "f11", "n*:52734", "p33705", "cpostgres", "f7", "n[::1]:5433", "f8", "n127.0.0.1:5433", ""].join("\n");
    expect(parseListeners(text)).toEqual([
      { pid: 545, command: "rapportd", host: "*", port: 52734 },
      { pid: 545, command: "rapportd", host: "*", port: 52734 },
      { pid: 33705, command: "postgres", host: "::1", port: 5433 },
      { pid: 33705, command: "postgres", host: "127.0.0.1", port: 5433 },
    ]);
  });

  it("splits addresses on the last colon", () => {
    expect(parseAddress("[fe80::1%lo0]:631")).toEqual({ host: "fe80::1%lo0", port: 631 });
    expect(parseAddress("nonsense")).toBeNull();
  });

  it("reads each process's folder and where its output goes", () => {
    const text = ["p10", "fcwd", "tDIR", "n/Users/me/app", "f1", "tCHR", "n/dev/ttys003", "f2", "tREG", "n/tmp/err.log", "p11", "fcwd", "tDIR", "n/", ""].join("\n");
    const files = parseProcessFiles(text);
    expect(files.get(10)).toEqual({
      cwd: "/Users/me/app",
      stdout: { type: "CHR", path: "/dev/ttys003" },
      stderr: { type: "REG", path: "/tmp/err.log" },
    });
    expect(files.get(11)).toEqual({ cwd: "/" });
  });

  it("knows which hosts only this Mac can reach", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("*")).toBe(false);
    expect(isLoopback("192.168.1.4")).toBe(false);
  });
});

describe("ps", () => {
  it("reads elapsed times", () => {
    expect(parseElapsed("00:09")).toBe(9);
    expect(parseElapsed("05:01")).toBe(301);
    expect(parseElapsed("02:00:00")).toBe(7200);
    expect(parseElapsed("03-15:28:08")).toBe(3 * 86400 + 15 * 3600 + 28 * 60 + 8);
  });

  it("reads both tables, with spaces in executables and command lines", () => {
    const stats = [
      "  545     1   545   501 03-15:28:08   0.0  12416 /usr/libexec/rapportd",
      "10552 10515 10515   501 03-14:52:52   0.9  48640 /Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper",
    ].join("\n");
    const commands = ["  545 /usr/libexec/rapportd", "10552 /Applications/Visual Studio Code.app/Contents/MacOS/Code Helper --type=utility"].join("\n");
    const procs = parseProcesses(stats, commands);
    expect(procs.get(10552)).toMatchObject({
      ppid: 10515,
      pgid: 10515,
      uid: 501,
      cpu: 0.9,
      rssKb: 48640,
      exe: "/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper",
      args: "/Applications/Visual Studio Code.app/Contents/MacOS/Code Helper --type=utility",
    });
    expect(procs.get(545)?.elapsedS).toBe(314_888);
  });
});
