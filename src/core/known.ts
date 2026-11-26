import { basename } from "node:path";

/** What a technology looks like in the list: its name and the colour of its dot. */
export type Tech = { name: string; color: string };

const t = (name: string, color: string): Tech => ({ name, color });

export const TECH = {
  next: t("Next.js", "#e5e5e5"),
  vite: t("Vite", "#a78bfa"),
  nest: t("NestJS", "#e0234e"),
  astro: t("Astro", "#ff5d01"),
  nuxt: t("Nuxt", "#00dc82"),
  svelte: t("SvelteKit", "#ff3e00"),
  remix: t("Remix", "#e5e5e5"),
  reactRouter: t("React Router", "#f44250"),
  angular: t("Angular", "#dd0031"),
  storybook: t("Storybook", "#ff4785"),
  prismaStudio: t("Prisma Studio", "#818cf8"),
  expo: t("Expo", "#e5e5e5"),
  webpack: t("webpack", "#8dd6f9"),
  express: t("Express", "#a3a3a3"),
  fastify: t("Fastify", "#e5e5e5"),
  hono: t("Hono", "#ff6a00"),
  koa: t("Koa", "#a3a3a3"),
  electron: t("Electron", "#9feaf9"),
  node: t("Node.js", "#5fa04e"),
  bun: t("Bun", "#fbf0df"),
  deno: t("Deno", "#70ffaf"),
  python: t("Python", "#ffd43b"),
  django: t("Django", "#44b78b"),
  flask: t("Flask", "#e5e5e5"),
  fastapi: t("FastAPI", "#05998b"),
  ruby: t("Ruby", "#cc342d"),
  rails: t("Rails", "#d30001"),
  php: t("PHP", "#777bb4"),
  laravel: t("Laravel", "#ff2d20"),
  go: t("Go", "#00add8"),
  rust: t("Rust", "#dea584"),
  java: t("Java", "#f89820"),
  hugo: t("Hugo", "#ff4088"),
  postgres: t("PostgreSQL", "#4169e1"),
  redis: t("Redis", "#ff4438"),
  rabbitmq: t("RabbitMQ", "#ff6600"),
  erlang: t("Erlang", "#a90533"),
  mongo: t("MongoDB", "#47a248"),
  mysql: t("MySQL", "#4479a1"),
  mariadb: t("MariaDB", "#c0765a"),
  memcached: t("Memcached", "#2fa4e7"),
  elastic: t("Elasticsearch", "#00bfb3"),
  nginx: t("nginx", "#009639"),
  caddy: t("Caddy", "#22b638"),
  apache: t("Apache", "#d22128"),
  traefik: t("Traefik", "#24a1c1"),
  minio: t("MinIO", "#c72e49"),
  ollama: t("Ollama", "#e5e5e5"),
  docker: t("Docker", "#2496ed"),
  app: t("App", "#9ca3af"),
  system: t("macOS", "#6b7280"),
  unknown: t("Program", "#6b7280"),
} as const;

export type TechKey = keyof typeof TECH;

/** Hints in a command line, checked before a project's dependencies (a Storybook in a Next project is Storybook). */
const COMMAND_HINTS: [RegExp, TechKey][] = [
  [/^next-server\b|\bnext(\.js)?\s+(dev|start)\b|\/next\/dist\//, "next"],
  [/\bstorybook\b/, "storybook"],
  [/\bprisma\s+studio\b|\/prisma\/build\/.*studio/i, "prismaStudio"],
  [/\bastro\b/, "astro"],
  [/\bnuxi?\b/, "nuxt"],
  [/\breact-router\b/, "reactRouter"],
  [/\bremix\b/, "remix"],
  [/\bng\s+serve\b|@angular\/cli/, "angular"],
  [/\bvite\b/, "vite"],
  [/\bnest\s+start\b|@nestjs\/cli/, "nest"],
  [/\bexpo\b|\bmetro\b/, "expo"],
  [/webpack(-dev-server|\s+serve)/, "webpack"],
  [/\bmanage\.py\s+runserver\b|\bdjango\b/, "django"],
  [/\buvicorn\b|\bfastapi\b/, "fastapi"],
  [/\bflask\b/, "flask"],
  [/\brails\b|\bpuma\b/, "rails"],
  [/\bartisan\s+serve\b/, "laravel"],
  [/\bhugo\b/, "hugo"],
];

/** package.json dependencies → framework, most specific first. */
const DEPENDENCY_HINTS: [string, TechKey][] = [
  ["next", "next"],
  ["nuxt", "nuxt"],
  ["@sveltejs/kit", "svelte"],
  ["astro", "astro"],
  ["@react-router/dev", "reactRouter"],
  ["@remix-run/dev", "remix"],
  ["@angular/core", "angular"],
  ["@nestjs/core", "nest"],
  ["expo", "expo"],
  ["electron", "electron"],
  ["vite", "vite"],
  ["hono", "hono"],
  ["fastify", "fastify"],
  ["koa", "koa"],
  ["express", "express"],
];

export function techFromCommand(args: string): TechKey | null {
  for (const [pattern, key] of COMMAND_HINTS) if (pattern.test(args)) return key;
  return null;
}

export function techFromDependencies(deps: Record<string, unknown>): TechKey | null {
  for (const [name, key] of DEPENDENCY_HINTS) if (name in deps) return key;
  return null;
}

/** The language runtime from the executable. */
export function techFromRuntime(exe: string): TechKey | null {
  const name = basename(exe).toLowerCase();
  if (name === "node" || name.startsWith("node")) return "node";
  if (name === "bun") return "bun";
  if (name === "deno") return "deno";
  if (name.startsWith("python")) return "python";
  if (name === "ruby") return "ruby";
  if (name.startsWith("php")) return "php";
  if (name === "java") return "java";
  if (exe.includes("/go-build")) return "go";
  if (/\/target\/(debug|release)\//.test(exe)) return "rust";
  return null;
}

export type Service = { tech: TechKey; name: string; formula?: string };

/**
 * Databases and other services, by executable. Homebrew installs keep the
 * formula in the path (…/Cellar/postgresql@16/16.14/bin/postgres), which gives
 * the version and the name for `brew services stop`.
 */
export function knownService(exe: string, args: string): Service | null {
  // Some servers rename their process to show their address ("redis-server *:6379"): keep the first word.
  const name = basename(exe.split(" ")[0]!.includes("/") ? exe.replace(/ .*$/, "") : exe).split(" ")[0]!;
  const formula = /(?:homebrew|\/usr\/local)\/(?:Cellar|opt)\/([^/]+)\//.exec(exe)?.[1];
  const version = formula?.split("@")[1];
  const named = (tech: TechKey) => ({
    tech,
    name: version ? `${TECH[tech].name} ${version}` : TECH[tech].name,
    ...(formula ? { formula } : {}),
  });
  if (name === "postgres" || name === "postmaster") return named("postgres");
  if (name === "redis-server") return named("redis");
  if (name === "beam.smp" && /rabbit/i.test(args)) return { ...named("rabbitmq"), formula: formula?.startsWith("erlang") ? "rabbitmq" : formula };
  if (name === "epmd") return { tech: "erlang", name: "Erlang port mapper" };
  if (name === "mongod") return named("mongo");
  if (name === "mysqld") return named("mysql");
  if (name === "mariadbd") return named("mariadb");
  if (name === "memcached") return named("memcached");
  if (name === "nginx") return named("nginx");
  if (name === "httpd") return named("apache");
  if (name === "caddy") return named("caddy");
  if (name === "traefik") return named("traefik");
  if (name === "minio") return named("minio");
  if (name === "ollama") return named("ollama");
  if (name === "java" && /elasticsearch/i.test(args)) return named("elastic");
  return null;
}

/** Programs that publish Docker containers' ports on the Mac. */
export function isDockerProxy(exe: string) {
  return /com\.docker\.|vpnkit|docker-proxy|OrbStack/i.test(exe);
}

/** Friendlier names for macOS's own listeners. */
const SYSTEM_NAMES: Record<string, string> = {
  ControlCenter: "AirPlay Receiver",
  rapportd: "Continuity (rapportd)",
  sharingd: "Sharing",
  mDNSResponder: "Bonjour",
  remoted: "Remote device",
  "screensharingd": "Screen Sharing",
  cupsd: "Printing (CUPS)",
};

const APP_NAMES: Record<string, string> = {
  "Code Helper": "VS Code",
  "Code Helper (Plugin)": "VS Code",
  Code: "VS Code",
  claude: "Claude",
  figma_agent: "Figma",
  FigmaAgent: "Figma",
  "Cursor Helper": "Cursor",
  "Cursor Helper (Plugin)": "Cursor",
};

/** A macOS program (not one of yours): its display name, or null. */
export function systemName(exe: string): string | null {
  if (!/^\/(System|usr\/libexec|usr\/sbin|sbin)\//.test(exe)) return null;
  const name = basename(exe);
  return SYSTEM_NAMES[name] ?? name;
}

/** An app (VS Code, Discord, Figma…): its name from the .app bundle, or null. */
export function appName(exe: string): string | null {
  const name = basename(exe);
  if (APP_NAMES[name]) return APP_NAMES[name]!;
  // The outermost bundle: /Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/… → Visual Studio Code
  const bundle = /\/([^/]+)\.app\/Contents\//.exec(exe)?.[1];
  if (!bundle) return null;
  return bundle === "Visual Studio Code" ? "VS Code" : bundle.replace(/Agent$/, "");
}

/** Shells and terminals: where a dev server's process tree stops going up. */
export function isShellOrTerminal(exe: string) {
  const name = basename(exe).replace(/^-/, "");
  return (
    ["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "nu", "login", "tmux", "screen", "launchd", "sudo"].includes(name) ||
    exe.includes(".app/Contents/")
  );
}
