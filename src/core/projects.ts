import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";

/** Files that mark the root of a project. */
const MARKERS = [
  "package.json",
  "deno.json",
  "deno.jsonc",
  "go.mod",
  "Cargo.toml",
  "pyproject.toml",
  "requirements.txt",
  "manage.py",
  "Gemfile",
  "composer.json",
  "mix.exs",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
];

export type Project = {
  /** The folder with the marker file, e.g. ~/code/revo/apps/web. */
  dir: string;
  /** The repository (or workspace) it belongs to, e.g. ~/code/revo. */
  root: string;
  /** "revo" */
  name: string;
  /** "apps/web" inside the repository, or null when the project is the repository. */
  sub: string | null;
  /** package.json dependencies and devDependencies, when there is one. */
  deps: Record<string, unknown>;
};

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const readJson = (path: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
};

/**
 * A place worth looking for a project: inside the home folder, outside
 * ~/Library and dot-folders (caches, editors' extensions), and cut before any
 * node_modules (a dev server's code often runs from there).
 */
export function candidateDir(path: string, home = homedir()): string | null {
  let dir = path.replace(/\/+$/, "");
  const nm = dir.indexOf(`${sep}node_modules${sep}`);
  if (nm !== -1) dir = dir.slice(0, nm);
  else if (dir.endsWith(`${sep}node_modules`)) dir = dirname(dir);
  if (!dir.startsWith(home + sep)) return null;
  const first = relative(home, dir).split(sep)[0] ?? "";
  if (first === "Library" || first.startsWith(".")) return null;
  if (existsSync(dir) && !isDir(dir)) dir = dirname(dir);
  return dir;
}

/** Absolute paths mentioned in a command line (`node /Users/me/app/server.js`). */
export function pathsInArgs(args: string): string[] {
  return args
    .split(/\s+/)
    .map((token) => token.replace(/^[^/]*=(?=\/)/, "")) // --config=/path → /path
    .filter((token) => token.startsWith("/"));
}

function findUp(start: string, stop: string, test: (dir: string) => boolean): string | null {
  for (let dir = start; dir.startsWith(stop + sep); dir = dirname(dir)) {
    if (test(dir)) return dir;
  }
  return null;
}

const cache = new Map<string, { at: number; project: Project | null }>();
const CACHE_MS = 30_000;

/** The project a process belongs to, from its folder first, then the paths in its command line. */
export function findProject(starts: (string | undefined)[], home = homedir()): Project | null {
  for (const start of starts) {
    if (!start) continue;
    const dir = candidateDir(start, home);
    if (!dir) continue;
    const cached = cache.get(dir);
    if (cached && Date.now() - cached.at < CACHE_MS) {
      if (cached.project) return cached.project;
      continue;
    }
    const project = lookup(dir, home);
    cache.set(dir, { at: Date.now(), project });
    if (project) return project;
  }
  return null;
}

function lookup(dir: string, home: string): Project | null {
  const projectDir = findUp(dir, home, (d) => MARKERS.some((m) => existsSync(join(d, m))));
  if (!projectDir) return null;
  const root =
    findUp(projectDir, home, (d) => existsSync(join(d, ".git"))) ??
    findUp(projectDir, home, (d) => existsSync(join(d, "pnpm-workspace.yaml")) || Boolean(readJson(join(d, "package.json"))?.workspaces)) ??
    projectDir;
  const pkg = readJson(join(projectDir, "package.json"));
  const deps = {
    ...((pkg?.dependencies as Record<string, unknown>) ?? {}),
    ...((pkg?.devDependencies as Record<string, unknown>) ?? {}),
  };
  return { dir: projectDir, root, name: basename(root), sub: relative(root, projectDir) || null, deps };
}

/** For tests. */
export function clearProjectCache() {
  cache.clear();
}
