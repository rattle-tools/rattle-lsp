// Copied from rattle-vscode (src/core/diagnostics.ts); keep the two in sync until a shared package exists.
// Parses compiler and Bazel output into diagnostics. Pure: no VS Code API.
//
// Formats handled (both observed in real output of the pinned toolchain):
//   rattle:  "error: <message>"            followed by " --> path:line:col" and detail lines
//   bazel:   "ERROR: /abs/path/BUILD.bazel:3:15: <message>"   (also WARNING:)
import * as path from "path";

export type Severity = "error" | "warning";

export interface ParsedDiagnostic {
  severity: Severity;
  message: string;
  /** Absolute path, resolved against the workspace root. */
  file: string;
  /** 0-based, as VS Code expects. */
  line: number;
  column: number;
  source: "rattle" | "bazel";
}

export interface ParseOptions {
  workspaceRoot: string;
  /** Prefix that a container sees the workspace under, e.g. "/workspace". */
  containerRoot?: string;
}

const RATTLE_HEADER = /^(error|warning)(?:\[[^\]]*\])?: (.+)$/;
const RATTLE_LOCATION = /^\s*--> (.+?):(\d+):(\d+)\s*$/;
const BAZEL_LINE = /^(ERROR|WARNING): ([^\s:][^:]*):(\d+):(\d+): (.+)$/;
const MAX_DETAIL_LINES = 24;

export function resolvePath(file: string, opts: ParseOptions): string {
  let f = file;
  if (opts.containerRoot && (f === opts.containerRoot || f.startsWith(opts.containerRoot + "/"))) {
    f = path.join(opts.workspaceRoot, f.slice(opts.containerRoot.length));
  }
  return path.isAbsolute(f) ? f : path.join(opts.workspaceRoot, f);
}

export function parseOutput(text: string, opts: ParseOptions): ParsedDiagnostic[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: ParsedDiagnostic[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const bz = BAZEL_LINE.exec(line);
    if (bz) {
      out.push({
        severity: bz[1] === "ERROR" ? "error" : "warning",
        message: bz[5],
        file: resolvePath(bz[2], opts),
        line: Math.max(0, parseInt(bz[3], 10) - 1),
        column: Math.max(0, parseInt(bz[4], 10) - 1),
        source: "bazel",
      });
      continue;
    }

    const hd = RATTLE_HEADER.exec(line);
    if (!hd) continue;
    // The location line follows within the next two lines.
    let loc: RegExpExecArray | null = null;
    let locAt = -1;
    for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
      loc = RATTLE_LOCATION.exec(lines[j]);
      if (loc) { locAt = j; break; }
    }
    if (!loc) continue;
    // Detail: indented lines after the location until a blank line or the next header,
    // skipping the source-excerpt gutter ("  |", "5 | code").
    const detail: string[] = [];
    for (let k = locAt + 1; k < lines.length && detail.length < MAX_DETAIL_LINES; k++) {
      const l = lines[k];
      if (l.trim() === "" || RATTLE_HEADER.test(l) || BAZEL_LINE.test(l) || /^found \d+ error/.test(l)) break;
      if (/^\s*\d*\s*\|/.test(l) || /^\s*\^+/.test(l)) continue;
      detail.push(l.trim());
    }
    out.push({
      severity: hd[1] === "error" ? "error" : "warning",
      message: detail.length ? `${hd[2]}\n${detail.join("\n")}` : hd[2],
      file: resolvePath(loc[1], opts),
      line: Math.max(0, parseInt(loc[2], 10) - 1),
      column: Math.max(0, parseInt(loc[3], 10) - 1),
      source: "rattle",
    });
  }
  return out;
}
