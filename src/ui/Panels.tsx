import { Box, Text, useInput } from "ink";
import { useEffect, useState } from "react";
import type { Entry } from "../core/scan";
import type { Deps } from "./deps";

/**
 * Open it on your phone: the address other devices on the same network use,
 * and a QR code for it (black on white so cameras read it on dark terminals too).
 */
export function NetworkView({ entry, url, deps, onClose }: { entry: Entry; url: string | null; deps: Deps; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    let live = true;
    void deps.qrCode(url).then((code) => live && setQr(code));
    return () => {
      live = false;
    };
  }, [url, deps]);

  useInput((input, key) => {
    if (key.escape || input === "q" || input === "n") onClose();
    else if (input === "c" && url) void deps.copy(url);
  });

  const title = `${entry.name}${entry.sub ? ` › ${entry.sub}` : ""}`;
  return (
    <Box flexDirection="column" paddingX={1}>
      <Text>
        <Text bold>On your network</Text>
        <Text dimColor> · </Text>
        <Text color="cyan">{title}</Text>
        <Text dimColor> · port {entry.port}</Text>
      </Text>
      <Box marginTop={1} flexDirection="column">
        {url ? (
          <>
            <Text>
              Open <Text color="cyan">{url}</Text> on a phone or computer on the same Wi-Fi, or scan:
            </Text>
            <Box marginTop={1} flexDirection="column">
              {(qr ?? "").split("\n").map((line, i) => (
                <Text key={i} color="black" backgroundColor="white">
                  {line}
                </Text>
              ))}
            </Box>
          </>
        ) : entry.reach === "local" ? (
          <Box flexDirection="column">
            <Text>Only this Mac can reach port {entry.port}: it listens on {entry.hosts.join(", ")}.</Text>
            <Text dimColor>
              To open it from your phone, start the server on all addresses (e.g. next dev -H 0.0.0.0, vite --host).
            </Text>
          </Box>
        ) : (
          <Text>This Mac isn't on a local network right now.</Text>
        )}
      </Box>
      <Box marginTop={1}>
        <Text dimColor>{url ? "c copy · esc back" : "esc back"}</Text>
      </Box>
    </Box>
  );
}

const KEYS: [string, string][] = [
  ["↑ ↓  PgUp PgDn  Home End", "move"],
  ["o  Enter", "open in the browser"],
  ["c", "copy the address"],
  ["n", "open it on your phone: network address and QR code"],
  ["k", "stop it (the whole dev server, one process, or the whole project)"],
  ["R", "restart (servers started with lsp run)"],
  ["l", "logs"],
  ["s", "sort: port, memory, CPU, uptime"],
  ["/", "filter by port, project, framework or command"],
  ["a", "show apps and macOS's own ports too"],
  ["r", "refresh now"],
  ["?", "this help"],
  ["q  Esc", "quit"],
];

export function HelpView({ onClose }: { onClose: () => void }) {
  useInput((input, key) => {
    if (key.escape || input === "q" || input === "?") onClose();
  });
  return (
    <Box flexDirection="column" paddingX={1}>
      <Text bold>Keys</Text>
      <Box marginTop={1} flexDirection="column">
        {KEYS.map(([keys, what]) => (
          <Box key={keys}>
            <Box width={26} flexShrink={0}>
              <Text color="cyan">{keys}</Text>
            </Box>
            <Text>{what}</Text>
          </Box>
        ))}
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text dimColor>Yellow uptime: a dev server running for days, or whose folder is gone.</Text>
        <Text dimColor>Yellow / red memory: over 1 GB / 2 GB.</Text>
        <Text dimColor>lsp run npm run dev: start a server through lsp to get its logs and restart.</Text>
      </Box>
      <Box marginTop={1}>
        <Text dimColor>esc back</Text>
      </Box>
    </Box>
  );
}
