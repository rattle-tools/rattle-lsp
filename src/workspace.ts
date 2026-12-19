// Name index across the files of the workspace. Lexical: name-based, no scoping or modules.
import * as fs from "fs";
import * as path from "path";
import { outline, flatten, Sym } from "./symbols";

const SKIP = new Set([".git", "node_modules", "target"]);
const MAX_FILES = 2000;
const MAX_BYTES = 1_000_000;

export interface Indexed { file: string; sym: Sym; text: string }

export class Index {
  private byFile = new Map<string, { text: string; syms: Sym[] }>();

  set(file: string, text: string): void { this.byFile.set(file, { text, syms: flatten(outline(text)) }); }
  delete(file: string): void { this.byFile.delete(file); }
  get(file: string) { return this.byFile.get(file); }

  scan(root: string): number {
    let count = 0;
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (count >= MAX_FILES) return;
        if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith("bazel-")) walk(path.join(dir, e.name)); continue; }
        if (!e.name.endsWith(".rt")) continue;
        const f = path.join(dir, e.name);
        try {
          if (fs.statSync(f).size > MAX_BYTES) continue;
          this.set(f, fs.readFileSync(f, "utf8")); count++;
        } catch { /* unreadable file: skip */ }
      }
    };
    try { walk(root); } catch { /* unreadable root */ }
    return count;
  }

  find(name: string): Indexed[] {
    const out: Indexed[] = [];
    for (const [file, v] of this.byFile) for (const sym of v.syms) if (sym.name === name && sym.kind !== "impl") out.push({ file, sym, text: v.text });
    return out;
  }

  search(query: string, limit = 200): Indexed[] {
    const q = query.toLowerCase();
    const out: Indexed[] = [];
    for (const [file, v] of this.byFile) for (const sym of v.syms) {
      if (sym.kind !== "impl" && sym.name.toLowerCase().includes(q)) { out.push({ file, sym, text: v.text }); if (out.length >= limit) return out; }
    }
    return out;
  }

  names(): Set<string> {
    const s = new Set<string>();
    for (const v of this.byFile.values()) for (const sym of v.syms) if (sym.kind !== "impl") s.add(sym.name);
    return s;
  }
}
