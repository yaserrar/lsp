import { execFile } from "node:child_process";

/**
 * Runs a command and returns its output. lsof exits with 1 when one of the
 * processes asked about is gone or out of reach, yet still prints the rest, so
 * by default a failing command's output is returned instead of an error.
 */
export function run(command: string, args: string[], { strict = false, timeout = 10_000 } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { maxBuffer: 32 * 1024 * 1024, timeout }, (error, stdout, stderr) => {
      if (error && (strict || !stdout)) {
        const message = stderr.trim() || error.message;
        reject(Object.assign(new Error(message), { code: (error as NodeJS.ErrnoException).code }));
      } else resolve(stdout);
    });
  });
}
