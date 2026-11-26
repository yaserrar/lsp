import { Box, Text } from "ink";
import { formatMemory, formatUptime, truncate } from "../core/format";
import type { Entry } from "../core/scan";

type Column = { key: string; title: string; width: number; align?: "right" };

/** Memory worth a look: over 1 GB ("warn"), over 2 GB ("high"). */
export function memoryLevel(rssKb: number): "warn" | "high" | null {
  if (rssKb > 2 * 1024 * 1024) return "high";
  if (rssKb > 1024 * 1024) return "warn";
  return null;
}

/** Where a row sits in its project: the first row names the project, the others hang under it. */
export type Branch = "first" | "middle" | "last" | null;

export function branches(entries: Entry[]): Branch[] {
  return entries.map((e, i) => {
    const prev = entries[i - 1];
    const next = entries[i + 1];
    const samePrev = Boolean(e.root && prev?.root === e.root);
    const sameNext = Boolean(e.root && next?.root === e.root);
    if (!samePrev) return sameNext ? "first" : null;
    return sameNext ? "middle" : "last";
  });
}

/** Which columns fit: the narrower the terminal, the fewer details. */
export function columnsFor(width: number): { columns: Column[]; nameWidth: number } {
  const all: (Column & { minWidth: number })[] = [
    { key: "port", title: "PORT", width: 7, minWidth: 0 },
    { key: "tech", title: "FRAMEWORK", width: 16, minWidth: 0 },
    { key: "pid", title: "PID", width: 8, minWidth: 72, align: "right" },
    { key: "up", title: "UP", width: 9, minWidth: 72, align: "right" },
    { key: "cpu", title: "CPU", width: 7, minWidth: 96, align: "right" },
    { key: "mem", title: "MEM", width: 7, minWidth: 96, align: "right" },
    { key: "reach", title: "REACH", width: 10, minWidth: 84 },
  ];
  const columns = all.filter((c) => width >= c.minWidth);
  const fixed = 2 + columns.reduce((sum, c) => sum + c.width, 0);
  return { columns, nameWidth: Math.max(12, width - fixed - 1) };
}

function cell(entry: Entry, key: string): { text: string; color?: string; dim?: boolean } {
  switch (key) {
    case "port":
      return { text: String(entry.port), color: "cyan" };
    case "pid":
      return { text: String(entry.pid), dim: true };
    case "up":
      return entry.stale ? { text: formatUptime(entry.elapsedS), color: "yellow" } : { text: formatUptime(entry.elapsedS), dim: true };
    case "cpu":
      return { text: `${entry.cpu.toFixed(1)}%`, dim: entry.cpu < 5, color: entry.cpu >= 50 ? "yellow" : undefined };
    case "mem": {
      const level = memoryLevel(entry.rssKb);
      return { text: formatMemory(entry.rssKb), dim: !level, color: level === "high" ? "red" : level === "warn" ? "yellow" : undefined };
    }
    case "reach":
      return entry.reach === "network" ? { text: "  network", color: "yellow" } : { text: "  local", dim: true };
    default:
      return { text: "" };
  }
}

function Row({ entry, selected, width, branch }: { entry: Entry; selected: boolean; width: number; branch: Branch }) {
  const { columns, nameWidth } = columnsFor(width);
  // A project's other ports hang under its first row: "├ apps/api", "└ apps/worker".
  const child = branch === "middle" || branch === "last";
  const label = child ? `${branch === "last" ? "└" : "├"} ${entry.sub ?? entry.name}` : entry.name;
  const sub = !child && entry.sub ? ` › ${entry.sub}` : "";
  const name = truncate(label, nameWidth - 1);
  const subText = truncate(sub, nameWidth - 1 - name.length);
  return (
    <Box flexShrink={0}>
      <Box width={2}>
        <Text color="cyan">{selected ? "❯" : " "}</Text>
      </Box>
      {columns.slice(0, 1).map((c) => (
        <Box key={c.key} width={c.width}>
          <Text color="cyan" bold={selected}>
            {String(entry.port)}
          </Text>
        </Box>
      ))}
      <Box width={nameWidth}>
        <Text bold={selected} wrap="truncate-end">
          {name}
          <Text dimColor>{subText}</Text>
        </Text>
      </Box>
      {columns.slice(1).map((c) => {
        if (c.key === "tech") {
          return (
            <Box key={c.key} width={c.width}>
              <Text wrap="truncate-end">
                <Text color={entry.tech.color}>● </Text>
                {entry.tech.name}
              </Text>
            </Box>
          );
        }
        const { text, color, dim } = cell(entry, c.key);
        return (
          <Box key={c.key} width={c.width} justifyContent={c.align === "right" ? "flex-end" : "flex-start"}>
            <Text color={color} dimColor={dim} wrap="truncate-end">
              {text}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

export function Table({
  entries,
  selectedId,
  width,
  height,
}: {
  entries: Entry[];
  selectedId: string | null;
  width: number;
  height: number;
}) {
  const { columns, nameWidth } = columnsFor(width);
  const rows = Math.max(1, height);
  const index = Math.max(0, entries.findIndex((e) => e.id === selectedId));
  // Keep the selection in view: scroll so it sits inside the window.
  const start = Math.min(Math.max(0, index - Math.floor(rows / 2)), Math.max(0, entries.length - rows));
  const visible = entries.slice(start, start + rows);
  const tree = branches(entries);

  return (
    <Box flexDirection="column" flexShrink={0}>
      <Box flexShrink={0}>
        <Box width={2} />
        {columns.slice(0, 1).map((c) => (
          <Box key={c.key} width={c.width}>
            <Text dimColor bold>
              {c.title}
            </Text>
          </Box>
        ))}
        <Box width={nameWidth}>
          <Text dimColor bold>
            PROJECT
          </Text>
        </Box>
        {columns.slice(1).map((c) => (
          <Box key={c.key} width={c.width} justifyContent={c.align === "right" ? "flex-end" : "flex-start"}>
            <Text dimColor bold>
              {c.key === "reach" ? `  ${c.title}` : c.title}
            </Text>
          </Box>
        ))}
      </Box>
      {visible.map((entry, i) => (
        <Row key={entry.id} entry={entry} selected={entry.id === selectedId} width={width} branch={tree[start + i] ?? null} />
      ))}
      {entries.length > rows && (
        <Text dimColor>
          {"  "}
          {visible.length > 1 ? `${start + 1}–${start + visible.length}` : start + 1} of {entries.length}
        </Text>
      )}
    </Box>
  );
}
