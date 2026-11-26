import { Box, Text, useInput } from "ink";
import { useEffect, useState } from "react";
import { tildify } from "../core/format";
import type { Entry } from "../core/scan";
import type { Deps } from "./deps";

const MAX_LINES = 5000;

/**
 * Live logs of one entry: follows the end like `tail -f`. ↑/↓ and page keys
 * scroll back (which pauses following), End or f follows again.
 */
export function LogsView({
  entry,
  deps,
  height,
  onClose,
}: {
  entry: Entry;
  deps: Deps;
  height: number;
  onClose: () => void;
}) {
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Lines scrolled up from the end; 0 = following. */
  const [back, setBack] = useState(0);
  const source = entry.logs;

  useEffect(() => {
    if (source.type === "none") return;
    return deps.followLogs(
      source,
      (incoming) => {
        setLines((prev) => {
          const next = prev.concat(incoming);
          return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
        });
        // Stay on the same lines while scrolled back.
        setBack((b) => (b > 0 ? b + incoming.length : 0));
      },
      setError,
    );
    // The source is fixed for the lifetime of this view.
  }, []);

  // Title, margin and footer; and one spare line (see App).
  const rows = Math.max(1, height - 4);
  const maxBack = Math.max(0, lines.length - rows);

  useInput((input, key) => {
    if (key.escape || input === "q" || input === "l") return onClose();
    if (key.upArrow) setBack((b) => Math.min(maxBack, b + 1));
    if (key.downArrow) setBack((b) => Math.max(0, b - 1));
    if (key.pageUp) setBack((b) => Math.min(maxBack, b + rows));
    if (key.pageDown) setBack((b) => Math.max(0, b - rows));
    if (key.home) setBack(maxBack);
    if (key.end || input === "f") setBack(0);
  });

  const title = `${entry.name}${entry.sub ? ` › ${entry.sub}` : ""}`;
  const where =
    source.type === "docker"
      ? `docker logs ${source.container}`
      : source.type === "file"
        ? `${tildify(source.path, deps.home)}${source.via === "run" ? " (lsp run)" : ""}`
        : "";
  const end = lines.length - Math.min(back, maxBack);
  const shown = lines.slice(Math.max(0, end - rows), end);

  return (
    <Box flexDirection="column" height={Math.max(1, height - 1)} overflow="hidden">
      <Text wrap="truncate-end">
        <Text bold>Logs</Text>
        <Text dimColor> · </Text>
        <Text color="cyan">{title}</Text>
        <Text dimColor>
          {" "}
          · port {entry.port}
          {where ? ` · ${where}` : ""}
        </Text>
      </Text>
      <Box flexDirection="column" flexGrow={1} marginTop={1}>
        {source.type === "none" ? (
          <NoLogs reason={source.reason} entry={entry} home={deps.home} />
        ) : error ? (
          <Text color="red">{error}</Text>
        ) : shown.length === 0 ? (
          <Text dimColor>Waiting for output…</Text>
        ) : (
          shown.map((line, i) => (
            <Text key={end - shown.length + i} wrap="truncate-end">
              {line || " "}
            </Text>
          ))
        )}
      </Box>
      <Text dimColor wrap="truncate-end">
        {source.type === "none"
          ? "esc back"
          : `↑↓ PgUp PgDn scroll · ${back > 0 ? "End follow (paused)" : "following"} · esc back`}
      </Text>
    </Box>
  );
}

function NoLogs({ reason, entry, home }: { reason: string; entry: Entry; home: string }) {
  const own = entry.kind === "project" || entry.kind === "other";
  return (
    <Box flexDirection="column" gap={1}>
      <Text>No logs for this one. {reason}</Text>
      {own && (
        <Box flexDirection="column">
          <Text>To see a dev server's logs here, start it through lsp:</Text>
          <Text color="cyan">
            {"  "}cd {tildify(entry.cwd ?? "<your project>", home)}
          </Text>
          <Text color="cyan">{"  "}lsp run npm run dev</Text>
          <Text dimColor>Its output still shows in that terminal, and lsp keeps a copy.</Text>
        </Box>
      )}
    </Box>
  );
}
