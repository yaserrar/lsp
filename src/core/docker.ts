import { run } from "./exec";
import type { TechKey } from "./known";

export type Container = { id: string; name: string; image: string };

/**
 * `docker ps --format '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Ports}}'` → the
 * container behind each published port on the Mac. Ports look like
 * "0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 127.0.0.1:8080-8081->80-81/tcp".
 */
export function parseDockerPs(text: string): Map<number, Container> {
  const byPort = new Map<number, Container>();
  for (const line of text.split("\n")) {
    const [id, name, image, ports] = line.split("\t");
    if (!id || !name || !image) continue;
    for (const match of (ports ?? "").matchAll(/:(\d+)(?:-(\d+))?->\d+(?:-\d+)?\/tcp/g)) {
      const from = Number(match[1]);
      const to = match[2] ? Number(match[2]) : from;
      for (let port = from; port <= to; port++) byPort.set(port, { id, name, image });
    }
  }
  return byPort;
}

/** Published ports of running containers, or an empty map without Docker. */
export async function dockerPorts(): Promise<Map<number, Container>> {
  try {
    const text = await run("docker", ["ps", "--format", "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Ports}}"], { strict: true, timeout: 4000 });
    return parseDockerPs(text);
  } catch {
    return new Map();
  }
}

/** postgres:16-alpine → PostgreSQL. */
export function techFromImage(image: string): TechKey {
  const name = image.split("/").pop()!.split(":")[0]!.toLowerCase();
  const table: [RegExp, TechKey][] = [
    [/postgres|postgis|timescale/, "postgres"],
    [/redis|valkey/, "redis"],
    [/rabbitmq/, "rabbitmq"],
    [/mongo/, "mongo"],
    [/mariadb/, "mariadb"],
    [/mysql/, "mysql"],
    [/memcached/, "memcached"],
    [/elasticsearch|opensearch/, "elastic"],
    [/nginx/, "nginx"],
    [/caddy/, "caddy"],
    [/traefik/, "traefik"],
    [/minio/, "minio"],
    [/ollama/, "ollama"],
    [/httpd|apache/, "apache"],
    [/^node$/, "node"],
    [/python/, "python"],
  ];
  return table.find(([pattern]) => pattern.test(name))?.[1] ?? "docker";
}
