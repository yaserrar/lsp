import { describe, expect, it } from "vitest";
import { parseDockerPs, techFromImage } from "../src/core/docker";
import { appName, knownService, systemName, techFromCommand, techFromDependencies, techFromRuntime } from "../src/core/known";

describe("recognising programs", () => {
  it("finds Homebrew services with their version and formula", () => {
    expect(knownService("/opt/homebrew/Cellar/postgresql@16/16.14/bin/postgres", "postgres -D x")).toEqual({
      tech: "postgres",
      name: "PostgreSQL 16",
      formula: "postgresql@16",
    });
    expect(knownService("/opt/homebrew/opt/redis/bin/redis-server", "redis-server 127.0.0.1:6379")).toMatchObject({ name: "Redis", formula: "redis" });
    expect(knownService("/opt/homebrew/Cellar/erlang/29.1.2/lib/erlang/erts-17/bin/beam.smp", "beam.smp -- -root rabbitmq")).toMatchObject({
      name: "RabbitMQ",
      formula: "rabbitmq",
    });
    expect(knownService("/usr/local/bin/node", "node server.js")).toBeNull();
    // Redis renames its process to include its address.
    expect(knownService("redis-server *:6390", "redis-server *:6390")).toMatchObject({ name: "Redis" });
    expect(knownService("/opt/homebrew/opt/redis/bin/redis-server 127.0.0.1:6379", "x")).toMatchObject({ name: "Redis", formula: "redis" });
  });

  it("names apps and macOS's own listeners", () => {
    expect(appName("/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper (Plugin).app/Contents/MacOS/Code Helper (Plugin)")).toBe("VS Code");
    expect(appName("/Applications/Discord.app/Contents/Frameworks/Discord Helper (Renderer).app/Contents/MacOS/Discord Helper (Renderer)")).toBe("Discord");
    expect(appName("/Users/me/Library/Application Support/Figma/FigmaAgent.app/Contents/MacOS/figma_agent")).toBe("Figma");
    expect(appName("/usr/local/bin/node")).toBeNull();
    expect(systemName("/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter")).toBe("AirPlay Receiver");
    expect(systemName("/opt/homebrew/bin/node")).toBeNull();
  });

  it("reads frameworks from command lines, dependencies and runtimes", () => {
    expect(techFromCommand("next-server (v16.4.0)")).toBe("next");
    expect(techFromCommand("node /app/node_modules/.bin/vite --port 5173")).toBe("vite");
    expect(techFromCommand("node /app/node_modules/.bin/storybook dev -p 6006")).toBe("storybook");
    expect(techFromCommand("node server.js")).toBeNull();
    expect(techFromDependencies({ react: "19", next: "16", vite: "7" })).toBe("next");
    expect(techFromDependencies({ "@nestjs/core": "11", express: "5" })).toBe("nest");
    expect(techFromRuntime("/Applications/Xcode.app/Contents/Developer/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app/Contents/MacOS/Python")).toBe("python");
    expect(techFromRuntime("/opt/homebrew/bin/node")).toBe("node");
    expect(techFromRuntime("/var/folders/x/go-build123/b001/exe/api")).toBe("go");
  });
});

describe("docker", () => {
  it("maps published ports to containers, ranges and IPv6 included", () => {
    const text = [
      "a1\tdb\tpostgres:16-alpine\t0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp",
      "b2\tweb\tnginx\t127.0.0.1:8080-8081->80-81/tcp",
      "c3\tworker\tmy/worker:latest\t",
    ].join("\n");
    const ports = parseDockerPs(text);
    expect(ports.get(5432)?.name).toBe("db");
    expect(ports.get(8081)?.name).toBe("web");
    expect(ports.size).toBe(3);
    expect(techFromImage("postgres:16-alpine")).toBe("postgres");
    expect(techFromImage("bitnami/redis:7")).toBe("redis");
    expect(techFromImage("my/worker:latest")).toBe("docker");
  });
});
