// Opt-in build runner. Running a build executes the project's build files and the Rattle compiler, which
// upstream says must not be used on untrusted code, so this only runs when a build command is configured.
import { spawn } from "child_process";
import { parseOutput, ParsedDiagnostic } from "./diagnostics";

export interface BuildResult { diagnostics: ParsedDiagnostic[]; exitCode: number | null; output: string }

export function runBuild(command: string[], cwd: string, signal?: AbortSignal): Promise<BuildResult> {
  return new Promise((resolve, reject) => {
    if (command.length === 0) return reject(new Error("empty build command"));
    const child = spawn(command[0], command.slice(1), { cwd, signal });
    let output = "";
    const sink = (d: Buffer) => { output += d.toString(); };
    child.stdout.on("data", sink);
    child.stderr.on("data", sink);
    child.on("error", reject);
    child.on("close", (code) => resolve({ diagnostics: parseOutput(output, { workspaceRoot: cwd }), exitCode: code, output }));
  });
}
