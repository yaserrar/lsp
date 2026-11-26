import { Box, Text } from "ink";
import { basename } from "node:path";
import { truncate } from "../core/format";
import type { Entry } from "../core/scan";

/** What each key in the stop prompt does, for one entry. */
export type KillChoice =
  | { key: "y"; label: string; action: { type: "pids"; pids: number[] } | { type: "container"; name: string } }
  | { key: "p"; label: string; action: { type: "pids"; pids: number[] } }
  | { key: "g"; label: string; action: { type: "pids"; pids: number[] } }
  | { key: "b"; label: string; action: { type: "brew"; formula: string } };

/**
 * What each key does for one entry. `project` is every row of the same project
 * (same root): with more than one, g stops them all.
 */
export function killChoices(entry: Entry, project: Entry[] = [entry]): KillChoice[] {
  const { kill } = entry;
  const processName = basename(entry.exe);
  if (kill.blocked) return [];
  const others = project.filter((e) => e.id !== entry.id && !e.kill.blocked);
  const all: KillChoice[] = others.length
    ? [
        {
          key: "g",
          label: `all of ${entry.name}: ports ${[entry, ...others].map((e) => e.port).sort((a, b) => a - b).join(", ")}`,
          action: {
            type: "pids",
            pids: [...new Set([entry, ...others].flatMap((e) => e.kill.tree?.pids ?? [e.pid]))],
          },
        },
      ]
    : [];
  if (kill.container) {
    return [{ key: "y", label: `docker stop ${kill.container}`, action: { type: "container", name: kill.container } }];
  }
  if (kill.formula) {
    return [
      { key: "b", label: `brew services stop ${kill.formula}`, action: { type: "brew", formula: kill.formula } },
      { key: "y", label: `kill it anyway (pid ${entry.pid}); macOS will likely start it again`, action: { type: "pids", pids: [entry.pid] } },
    ];
  }
  if (kill.tree) {
    const children = kill.tree.pids.length - 1;
    return [
      {
        key: "y",
        label: `the whole dev server: ${truncate(kill.tree.command, 60)} and the ${children} process${children > 1 ? "es" : ""} it started`,
        action: { type: "pids", pids: kill.tree.pids },
      },
      { key: "p", label: `only this process (${processName}, pid ${entry.pid})`, action: { type: "pids", pids: [entry.pid] } },
      ...all,
    ];
  }
  return [{ key: "y", label: `stop ${processName} (pid ${entry.pid})`, action: { type: "pids", pids: [entry.pid] } }, ...all];
}

/** Lines the prompt takes: border (2), title, the optional notes, the choices (or why not), cancel. */
export function killPromptHeight(entry: Entry, project?: Entry[]): number {
  const notes = (entry.kill.formula ? 1 : 0) + (entry.kind === "app" || entry.kind === "system" ? 1 : 0);
  const body = entry.kill.blocked ? 1 : killChoices(entry, project).length;
  return 2 + 1 + notes + body + 1;
}

export function KillPrompt({ entry, project, busy }: { entry: Entry; project?: Entry[]; busy: boolean }) {
  const choices = killChoices(entry, project);
  const title = `${entry.name}${entry.sub ? ` › ${entry.sub}` : ""}`;
  return (
    <Box flexDirection="column" flexShrink={0} borderStyle="round" borderColor="red" paddingX={1}>
      <Text bold>
        Stop <Text color="cyan">{title}</Text> on port {entry.port}?
      </Text>
      {entry.kill.formula && (
        <Text dimColor>It's a Homebrew service: launchd starts it again if it's only killed.</Text>
      )}
      {entry.kind === "app" || entry.kind === "system" ? (
        <Text color="yellow">This is part of {entry.kind === "system" ? "macOS" : `the ${entry.name} app`}, not one of your projects.</Text>
      ) : null}
      {entry.kill.blocked ? (
        <Text color="yellow">{entry.kill.blocked}</Text>
      ) : (
        choices.map((choice) => (
          <Text key={choice.key}>
            <Text color="red" bold>
              {"  "}
              {choice.key}
            </Text>
            {"  "}
            {choice.label}
          </Text>
        ))
      )}
      <Text dimColor>{busy ? "  Stopping…" : "  esc  cancel"}</Text>
    </Box>
  );
}
