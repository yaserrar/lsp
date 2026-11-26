import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { candidateDir, clearProjectCache, findProject, pathsInArgs } from "../src/core/projects";

let home: string;
beforeEach(() => {
  clearProjectCache();
  home = realpathSync(mkdtempSync(join(tmpdir(), "lsp-home-")));
  // A monorepo: ~/code/revo (git) with apps/web (Next) inside.
  mkdirSync(join(home, "code/revo/.git"), { recursive: true });
  writeFileSync(join(home, "code/revo/package.json"), JSON.stringify({ name: "revo", workspaces: ["apps/*"] }));
  mkdirSync(join(home, "code/revo/apps/web/src"), { recursive: true });
  writeFileSync(join(home, "code/revo/apps/web/package.json"), JSON.stringify({ name: "@revo/web", dependencies: { next: "16" } }));
  // A standalone Python project.
  mkdirSync(join(home, "code/api"), { recursive: true });
  writeFileSync(join(home, "code/api/requirements.txt"), "fastapi\n");
});

describe("finding the project", () => {
  it("names a project inside a repository after the repository, with its folder", () => {
    const project = findProject([join(home, "code/revo/apps/web/src")], home);
    expect(project).toMatchObject({ name: "revo", sub: "apps/web", root: join(home, "code/revo") });
    expect(project?.deps).toHaveProperty("next");
  });

  it("finds projects from a path in the command line, cut before node_modules", () => {
    const fromArgs = pathsInArgs(`node ${home}/code/revo/node_modules/.pnpm/next@16/node_modules/next/dist/bin/next dev`);
    expect(findProject([undefined, ...fromArgs], home)).toMatchObject({ name: "revo", sub: null });
  });

  it("finds projects without package.json", () => {
    expect(findProject([join(home, "code/api")], home)).toMatchObject({ name: "api", sub: null, deps: {} });
  });

  it("ignores places outside home, ~/Library and dot-folders", () => {
    expect(candidateDir("/", home)).toBeNull();
    expect(candidateDir(join(home, "Library/Application Support/x"), home)).toBeNull();
    expect(candidateDir(join(home, ".vscode/extensions/x"), home)).toBeNull();
    expect(findProject([join(home, "code")], home)).toBeNull();
  });

  it("reads --flag=/path arguments", () => {
    expect(pathsInArgs("node --config=/a/b.js /c/d.js -p 3000")).toEqual(["/a/b.js", "/c/d.js"]);
  });
});
