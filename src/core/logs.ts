import { spawn } from "node:child_process";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import type { LogSource } from "./scan";

/**
 * Makes a line of terminal output safe to draw: keeps colours (SGR codes),
 * drops everything that moves the cursor or clears the screen, and for
 * progress bars redrawn with \r keeps only the last version of the line.
 */
export function cleanLine(raw: string): string {
  const parts = raw.replace(/\r+$/, "").split("\r");
  const last = parts[parts.length - 1] ?? "";
  return last
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "") // OSC (titles, links)
    .replace(/\x1b\[[0-9;?]*[A-Za-ln-z@~]/g, "") // CSI except "m" (colours)
    .replace(/\x1b[()][A-Za-z0-9]|\x1b[=>78DEHM]/g, "")
    .replace(/\t/g, "  ")
    .replace(/[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f]/g, "");
}

/** Splits incoming chunks into whole lines, keeping a partial last line for the next chunk. */
export function lineSplitter(onLines: (lines: string[]) => void) {
  let rest = "";
  return (chunk: string) => {
    const text = rest + chunk;
    const lines = text.split("\n");
    rest = lines.pop() ?? "";
    if (lines.length) onLines(lines.map(cleanLine));
  };
}

const INITIAL_BYTES = 128 * 1024;

/** Follows a growing file like `tail -f`, starting with its last 128 KB. Returns a stop function. */
export function followFile(path: string, onLines: (lines: string[]) => void, onError: (message: string) => void, pollMs = 300) {
  const push = lineSplitter(onLines);
  let offset = 0;
  let first = true;
  let stopped = false;

  const read = () => {
    if (stopped) return;
    try {
      const size = statSync(path).size;
      if (size < offset) offset = 0; // truncated or replaced
      if (first) {
        offset = Math.max(0, size - INITIAL_BYTES);
      }
      if (size > offset) {
        const fd = openSync(path, "r");
        try {
          const buffer = Buffer.alloc(Math.min(size - offset, 4 * 1024 * 1024));
          const bytes = readSync(fd, buffer, 0, buffer.length, offset);
          offset += bytes;
          let text = buffer.subarray(0, bytes).toString("utf8");
          // Started mid-file: drop the first, partial line.
          if (first && size > INITIAL_BYTES) text = text.slice(text.indexOf("\n") + 1);
          push(text);
        } finally {
          closeSync(fd);
        }
      }
      first = false;
    } catch (error) {
      onError(`Can't read ${path}: ${(error as Error).message}`);
      stopped = true;
      return;
    }
    timer = setTimeout(read, pollMs);
  };
  let timer = setTimeout(read, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** `docker logs -f --tail 300 <container>`. Returns a stop function. */
export function followDocker(container: string, onLines: (lines: string[]) => void, onError: (message: string) => void) {
  const child = spawn("docker", ["logs", "-f", "--tail", "300", container], { stdio: ["ignore", "pipe", "pipe"] });
  const out = lineSplitter(onLines);
  const err = lineSplitter(onLines);
  child.stdout.setEncoding("utf8").on("data", out);
  child.stderr.setEncoding("utf8").on("data", err);
  child.on("error", (error) => onError(`docker logs failed: ${error.message}`));
  return () => child.kill();
}

export function followLogs(source: LogSource, onLines: (lines: string[]) => void, onError: (message: string) => void) {
  if (source.type === "file") return followFile(source.path, onLines, onError);
  if (source.type === "docker") return followDocker(source.container, onLines, onError);
  return () => {};
}
