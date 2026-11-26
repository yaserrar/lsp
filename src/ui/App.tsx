import { Box, type Key, Text, useApp, useInput, useWindowSize } from "ink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { networkUrl } from "../core/actions";
import { formatMemory, tildify, truncate } from "../core/format";
import { type Entry, HIDDEN_KINDS } from "../core/scan";
import type { Deps } from "./deps";
import { KillPrompt, killChoices, killPromptHeight } from "./KillPrompt";
import { LogsView } from "./LogsView";
import { HelpView, NetworkView } from "./Panels";
import { memoryLevel, Table } from "./Table";

type Status = { text: string; tone: "info" | "ok" | "error" };
type Mode =
  | { type: "list" }
  | { type: "kill"; entry: Entry }
  | { type: "logs"; entry: Entry }
  | { type: "network"; entry: Entry }
  | { type: "help" };

export const SORTS = ["port", "memory", "cpu", "uptime"] as const;
export type Sort = (typeof SORTS)[number];
const SORT_LABEL: Record<Sort, string> = { port: "port", memory: "memory", cpu: "CPU", uptime: "uptime" };

/** Port order keeps scan's grouping (projects together); the others put the biggest first. */
export function sortBy(entries: Entry[], sort: Sort): Entry[] {
  if (sort === "port") return entries;
  const value = (e: Entry) => (sort === "memory" ? e.rssKb : sort === "cpu" ? e.cpu : e.elapsedS);
  return [...entries].sort((a, b) => value(b) - value(a) || a.port - b.port);
}

/** Scans now and then every `intervalMs`, one scan at a time. */
function usePorts(scan: Deps["scan"], intervalMs: number) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scannedAt, setScannedAt] = useState(0);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      setEntries(await scan());
      setError(null);
      setScannedAt(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [scan]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, intervalMs);
    };
    void loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh, intervalMs]);

  return { entries, error, scannedAt, refresh };
}

/** Does an entry match the filter text (port, project, framework, command)? */
export function matches(entry: Entry, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [String(entry.port), entry.name, entry.sub ?? "", entry.tech.name, entry.args, entry.cwd ?? ""].some((field) =>
    field.toLowerCase().includes(q),
  );
}

/** The third detail line: what's worth knowing about the selected row. */
function notes(entry: Entry): { text: string; color?: string }[] {
  const list: { text: string; color?: string }[] = [];
  if (entry.stale) list.push({ text: entry.stale, color: "yellow" });
  const level = memoryLevel(entry.rssKb);
  if (level) list.push({ text: `Uses ${formatMemory(entry.rssKb)} of memory.`, color: level === "high" ? "red" : "yellow" });
  if (entry.run) list.push({ text: `Started with lsp run: ${entry.run.command}` });
  return list;
}

export function App({ deps, intervalMs = 2000 }: { deps: Deps; intervalMs?: number }) {
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();
  const { entries, error, scannedAt, refresh } = usePorts(deps.scan, intervalMs);

  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [sort, setSort] = useState<Sort>("port");
  /** The sort as of the last key, ahead of rendering (keys can arrive several at once). */
  const sortRef = useRef<Sort>("port");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ type: "list" });
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  /** Pressing o on a port that doesn't answer HTTP warns first; a second o opens anyway. */
  const [openAnyway, setOpenAnyway] = useState<string | null>(null);
  const lan = useMemo(() => deps.lanAddress(), [deps, scannedAt]);

  useEffect(() => {
    if (!status || status.tone === "error") return;
    const timer = setTimeout(() => setStatus(null), 5000);
    return () => clearTimeout(timer);
  }, [status]);

  const all = entries ?? [];
  const visible = useMemo(
    () => sortBy(all.filter((e) => (showAll || !HIDDEN_KINDS.includes(e.kind)) && matches(e, filter)), sort),
    [all, showAll, filter, sort],
  );
  const hiddenCount = showAll ? 0 : all.filter((e) => HIDDEN_KINDS.includes(e.kind)).length;
  const index = Math.max(0, visible.findIndex((e) => e.id === selectedId));
  const selected = visible[index] ?? null;
  /** Every row of the same project as `entry` (by root). */
  const projectOf = (entry: Entry) => (entry.root ? all.filter((e) => e.root === entry.root) : [entry]);

  // Keep a valid selection as rows come and go.
  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
  }, [selected, selectedId]);

  const say = (text: string, tone: Status["tone"] = "info") => setStatus({ text, tone });

  // Keys held down arrive several per chunk, all handled before the next render:
  // each move must start from the selection the previous one left, not from this render's.
  const move = (delta: number) => {
    if (!visible.length) return;
    setSelectedId((current) => {
      const from = Math.max(0, visible.findIndex((e) => e.id === current));
      return visible[Math.min(visible.length - 1, Math.max(0, from + delta))]!.id;
    });
    setOpenAnyway(null);
  };

  const open = async (entry: Entry) => {
    const url = deps.urlFor(entry);
    if (openAnyway !== entry.id && !(await deps.answersHttp(url))) {
      setOpenAnyway(entry.id);
      say(`${url} doesn't answer HTTP (${entry.tech.name}?). Press o again to open it anyway.`);
      return;
    }
    setOpenAnyway(null);
    const result = await deps.open(url);
    say(result.message, result.ok ? "ok" : "error");
  };

  const copy = async (entry: Entry) => {
    const result = await deps.copy(networkUrl(entry, lan) ?? deps.urlFor(entry));
    say(result.message, result.ok ? "ok" : "error");
  };

  const restart = async (entry: Entry) => {
    if (!entry.run) {
      say("R restarts servers started with lsp run (e.g. lsp run npm run dev). k stops this one.");
      return;
    }
    setBusy(true);
    say(`Restarting ${entry.run.command}…`);
    const result = await deps.restart(entry);
    setBusy(false);
    say(result.message, result.ok ? "ok" : "error");
    await refresh();
  };

  const runKill = async (entry: Entry, key: string) => {
    const choice = killChoices(entry, projectOf(entry)).find((c) => c.key === key);
    if (!choice) return;
    setBusy(true);
    const { action } = choice;
    const result =
      action.type === "container"
        ? await deps.stopContainer(action.name)
        : action.type === "brew"
          ? await deps.stopBrewService(action.formula)
          : await deps.stopProcesses(action.pids);
    setBusy(false);
    setMode({ type: "list" });
    const name = choice.key === "g" ? `all of ${entry.name}` : `${entry.name}${entry.sub ? ` › ${entry.sub}` : ""} (port ${entry.port})`;
    if (result.ok) say(result.message || `Stopped ${name}.`, "ok");
    else say(result.message, "error");
    await refresh();
  };

  const handleKey = (input: string, key: Key) => {
    if (mode.type === "kill") {
      if (key.escape || input === "n" || input === "q") return setMode({ type: "list" });
      void runKill(mode.entry, input);
      return;
    }

    if (filtering) {
      if (key.escape) {
        setFilter("");
        setFiltering(false);
      } else if (key.return) setFiltering(false);
      else if (key.backspace || key.delete) setFilter((f) => f.slice(0, -1));
      else if (key.upArrow) move(-1);
      else if (key.downArrow) move(1);
      else if (input && !key.ctrl && !key.meta) setFilter((f) => f + input);
      return;
    }

    if (input === "q") return exit();
    if (key.escape) {
      if (filter) return setFilter("");
      return exit();
    }
    if (key.upArrow) move(-1);
    else if (key.downArrow) move(1);
    else if (key.pageUp) move(-10);
    else if (key.pageDown) move(10);
    else if (key.home) move(-visible.length);
    else if (key.end) move(visible.length);
    else if (input === "/") setFiltering(true);
    else if (input === "a") setShowAll((s) => !s);
    else if (input === "?") setMode({ type: "help" });
    else if (input === "s") {
      const next = SORTS[(SORTS.indexOf(sortRef.current) + 1) % SORTS.length]!;
      sortRef.current = next;
      setSort(next);
      say(next === "port" ? "Sorted by port, projects together." : `Sorted by ${SORT_LABEL[next]}, highest first.`);
    } else if (input === "r") {
      say("Refreshed.");
      void refresh();
    } else if (!selected) return;
    else if (input === "o" || key.return) void open(selected);
    else if (input === "c") void copy(selected);
    else if (input === "n") setMode({ type: "network", entry: selected });
    else if (input === "k" || input === "x") setMode({ type: "kill", entry: selected });
    else if (input === "R") void restart(selected);
    else if (input === "l") setMode({ type: "logs", entry: selected });
  };

  useInput(
    (input, key) => {
      if (busy) return;
      // Letters typed quickly arrive as one chunk ("ss"). Outside the filter each letter is
      // a command, so handle them one by one. The filter takes the text as it is.
      if (!filtering && mode.type === "list" && input.length > 1 && !key.ctrl && !key.meta) {
        const letters = [...input];
        for (const [i, letter] of letters.entries()) {
          // "/post": the rest is what to filter by.
          if (letter === "/") {
            setFiltering(true);
            setFilter(letters.slice(i + 1).join(""));
            return;
          }
          handleKey(letter, key);
          // A letter that opens another screen (stop prompt, logs, phone, help) ends the chunk:
          // the next letters belong to that screen, not to the list.
          if ("kxln?".includes(letter)) return;
        }
        return;
      }
      handleKey(input, key);
    },
    { isActive: mode.type === "list" || mode.type === "kill" },
  );

  const back = () => setMode({ type: "list" });
  if (mode.type === "logs") return <LogsView entry={mode.entry} deps={deps} height={rows} onClose={back} />;
  if (mode.type === "network") {
    return <NetworkView entry={mode.entry} url={networkUrl(mode.entry, lan)} deps={deps} onClose={back} />;
  }
  if (mode.type === "help") return <HelpView onClose={back} />;

  const projects = new Set(all.filter((e) => e.kind === "project").map((e) => e.root ?? e.id)).size;
  const stale = all.filter((e) => e.stale).length;
  const selectedNotes = selected ? notes(selected) : [];
  const selectedNetwork = selected ? networkUrl(selected, lan) : null;

  // The frame is rows - 1 lines (see below). Around the table: header + margin (2), table header (1),
  // the "+ N hidden" line, the detail with its margin (4) or the stop prompt, and the footer with its margin (2).
  // When the list doesn't fit, one more line says "1–5 of 17".
  const below = mode.type === "kill" ? killPromptHeight(mode.entry, projectOf(mode.entry)) : 4;
  const fixed = 2 + 1 + (hiddenCount && !filter ? 1 : 0) + below + 2;
  const fits = rows - 1 - fixed;
  const tableRows = Math.max(1, visible.length > fits ? fits - 1 : fits);

  // The frame is one line shorter than the window: a frame that fills or overflows it
  // makes Ink clear the whole screen on every update.
  return (
    <Box flexDirection="column" height={Math.max(1, rows - 1)} overflow="hidden" paddingX={1}>
      <Box justifyContent="space-between" flexShrink={0}>
        <Text>
          <Text backgroundColor="cyan" color="black" bold>
            {" lsp "}
          </Text>
          <Text dimColor>
            {" "}
            {all.length} port{all.length === 1 ? "" : "s"} · {projects} project{projects === 1 ? "" : "s"}
          </Text>
          {stale > 0 && <Text color="yellow"> · {stale} stale</Text>}
          {sort !== "port" && <Text dimColor> · by {SORT_LABEL[sort]}</Text>}
        </Text>
        <Text dimColor>{error ? <Text color="red">scan failed</Text> : scannedAt ? "live" : "scanning…"}</Text>
      </Box>

      <Box marginTop={1} flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">
        {entries === null ? (
          <Text dimColor>Looking at your ports…</Text>
        ) : visible.length === 0 ? (
          <Text dimColor>
            {filter
              ? `No port matches "${filter}".`
              : all.length
                ? "Only apps and macOS are listening: press a to see them."
                : "Nothing is listening on any port."}
          </Text>
        ) : (
          <Table entries={visible} selectedId={selected?.id ?? null} width={columns - 2} height={tableRows} />
        )}
        {hiddenCount > 0 && !filter && (
          <Text dimColor>
            {"  "}+ {hiddenCount} used by apps and macOS · <Text color="cyan">a</Text> to show
          </Text>
        )}
      </Box>

      {mode.type === "kill" ? (
        <KillPrompt entry={mode.entry} project={projectOf(mode.entry)} busy={busy} />
      ) : (
        selected && (
          <Box flexDirection="column" flexShrink={0} marginTop={1}>
            <Text dimColor wrap="truncate-end">
              {truncate(selected.args, Math.max(10, columns - 4))}
            </Text>
            <Text dimColor wrap="truncate-end">
              {selected.cwd ? `${tildify(selected.cwd, deps.home)} · ` : ""}
              {selected.hosts.map((h) => (h.includes(":") ? `[${h}]` : h)).join(", ")}:{selected.port}
              {selectedNetwork ? (
                <Text>
                  {" · "}on your network <Text color="cyan">{selectedNetwork}</Text>
                </Text>
              ) : null}
            </Text>
            <Text wrap="truncate-end">
              {selectedNotes.length ? (
                selectedNotes.map((note, i) => (
                  <Text key={i}>
                    {i ? <Text dimColor> · </Text> : null}
                    <Text color={note.color} dimColor={!note.color}>
                      {note.text}
                    </Text>
                  </Text>
                ))
              ) : (
                <Text> </Text>
              )}
            </Text>
          </Box>
        )
      )}

      <Box marginTop={1} flexShrink={0}>
        {error ? (
          <Text color="red" wrap="truncate-end">
            {error}
          </Text>
        ) : status ? (
          <Text color={status.tone === "error" ? "red" : status.tone === "ok" ? "green" : undefined} wrap="truncate-end">
            {status.text}
          </Text>
        ) : filtering || filter ? (
          <Text wrap="truncate-end">
            <Text color="cyan">/</Text>
            {filter}
            {filtering ? <Text inverse> </Text> : <Text dimColor> (esc clears)</Text>}
          </Text>
        ) : (
          <Keys />
        )}
      </Box>
    </Box>
  );
}

function Keys() {
  const keys: [string, string][] = [
    ["↑↓", "move"],
    ["o", "open"],
    ["k", "kill"],
    ["R", "restart"],
    ["l", "logs"],
    ["n", "phone"],
    ["s", "sort"],
    ["/", "filter"],
    ["?", "more"],
    ["q", "quit"],
  ];
  return (
    <Text wrap="truncate-end">
      {keys.map(([k, label], i) => (
        <Text key={k}>
          {i ? "  " : ""}
          <Text color="cyan">{k}</Text>
          <Text dimColor> {label}</Text>
        </Text>
      ))}
    </Text>
  );
}
