/** Pure parsers for the output of lsof and ps (macOS). */

export type Listener = { pid: number; command: string; host: string; port: number };

/** "*:3000" | "127.0.0.1:5433" | "[::1]:5433" → host and port. */
export function parseAddress(name: string): { host: string; port: number } | null {
  const match = /^(.*):(\d+)$/.exec(name.trim());
  if (!match) return null;
  const host = match[1]!.replace(/^\[(.*)\]$/, "$1");
  return { host, port: Number(match[2]) };
}

/**
 * `lsof -nP -iTCP -sTCP:LISTEN -Fpcn`: one field per line, a letter then the
 * value: p<pid>, c<command>, then for each open socket f<fd> and n<address>.
 */
export function parseListeners(text: string): Listener[] {
  const listeners: Listener[] = [];
  let pid = 0;
  let command = "";
  for (const line of text.split("\n")) {
    const field = line[0];
    const value = line.slice(1);
    if (field === "p") pid = Number(value);
    else if (field === "c") command = value;
    else if (field === "n" && pid) {
      const address = parseAddress(value);
      if (address) listeners.push({ pid, command, ...address });
    }
  }
  return listeners;
}

export type OpenFile = { type: string; path: string };
export type ProcessFiles = { cwd?: string; stdout?: OpenFile; stderr?: OpenFile };

/** `lsof -a -p <pids> -d cwd,1,2 -Fpftn`: each process's folder and where its output goes. */
export function parseProcessFiles(text: string): Map<number, ProcessFiles> {
  const files = new Map<number, ProcessFiles>();
  let current: ProcessFiles | null = null;
  let fd = "";
  let type = "";
  for (const line of text.split("\n")) {
    const field = line[0];
    const value = line.slice(1);
    if (field === "p") {
      current = {};
      files.set(Number(value), current);
    } else if (field === "f") {
      fd = value;
      type = "";
    } else if (field === "t") type = value;
    else if (field === "n" && current) {
      if (fd === "cwd") current.cwd = value;
      else if (fd === "1") current.stdout = { type, path: value };
      else if (fd === "2") current.stderr = { type, path: value };
    }
  }
  return files;
}

/** ps elapsed time, "[[DD-]HH:]MM:SS", in seconds. */
export function parseElapsed(text: string): number {
  const [days, rest] = text.includes("-") ? text.split("-") : ["0", text];
  const parts = rest!.split(":").map(Number);
  while (parts.length < 3) parts.unshift(0);
  const [h, m, s] = parts as [number, number, number];
  return Number(days) * 86_400 + h * 3600 + m * 60 + s;
}

export type Proc = {
  pid: number;
  ppid: number;
  pgid: number;
  uid: number;
  elapsedS: number;
  cpu: number;
  rssKb: number;
  /** The executable, a full path on macOS. */
  exe: string;
  /** The full command line. */
  args: string;
};

/**
 * Two ps tables of every process: `ps -A -o pid=,ppid=,pgid=,uid=,etime=,%cpu=,rss=,comm=`
 * and `ps -A -o pid=,args=`. The last column of each may contain spaces.
 */
export function parseProcesses(stats: string, commands: string): Map<number, Proc> {
  const args = new Map<number, string>();
  for (const line of commands.split("\n")) {
    const match = /^\s*(\d+)\s(.*)$/.exec(line);
    if (match) args.set(Number(match[1]), match[2]!.trim());
  }
  const procs = new Map<number, Proc>();
  for (const line of stats.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const exe = match[8]!.trim();
    procs.set(pid, {
      pid,
      ppid: Number(match[2]),
      pgid: Number(match[3]),
      uid: Number(match[4]),
      elapsedS: parseElapsed(match[5]!),
      cpu: Number(match[6]),
      rssKb: Number(match[7]),
      exe,
      args: args.get(pid) ?? exe,
    });
  }
  return procs;
}

/** Hosts that only this Mac can reach. */
export function isLoopback(host: string) {
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}
