import {
  answersHttp,
  copyToClipboard,
  lanAddress,
  openInBrowser,
  qrCode,
  restartRun,
  type Result,
  stopBrewService,
  stopContainer,
  stopProcesses,
  urlFor,
} from "../core/actions";
import { followLogs } from "../core/logs";
import { type Entry, type LogSource, scan } from "../core/scan";

/** Everything the interface does to the outside world, swappable in tests. */
export type Deps = {
  scan: () => Promise<Entry[]>;
  urlFor: (entry: Entry) => string;
  answersHttp: (url: string) => Promise<boolean>;
  open: (url: string) => Promise<Result>;
  copy: (text: string) => Promise<Result>;
  stopProcesses: (pids: number[]) => Promise<Result>;
  stopContainer: (name: string) => Promise<Result>;
  stopBrewService: (formula: string) => Promise<Result>;
  restart: (entry: Entry) => Promise<Result>;
  followLogs: (source: LogSource, onLines: (lines: string[]) => void, onError: (message: string) => void) => () => void;
  /** This Mac's address on the local network. */
  lanAddress: () => string | null;
  qrCode: (text: string) => Promise<string>;
  home: string;
};

export const realDeps = (home: string): Deps => ({
  scan,
  urlFor,
  answersHttp,
  open: openInBrowser,
  copy: copyToClipboard,
  stopProcesses,
  stopContainer,
  stopBrewService,
  restart: restartRun,
  followLogs,
  lanAddress: () => lanAddress(),
  qrCode,
  home,
});
