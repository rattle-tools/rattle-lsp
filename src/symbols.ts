// Lexical outline of a Rattle file. It reads tokens, not syntax trees, so it can be wrong about code that
// macros generate and does not resolve names. It is good enough for an outline and name-based navigation.
import { lex, Token, CLAUSE_WORDS } from "./lexer";

export type SymbolKind = "function" | "struct" | "enum" | "trait" | "module" | "impl" | "const" | "static" | "type" | "ghost";

export interface Sym {
  name: string;
  kind: SymbolKind;
  /** Whole item, offsets half-open. */
  start: number;
  end: number;
  /** Just the name. */
  nameStart: number;
  nameEnd: number;
  children: Sym[];
}

const CLAUSES = new Set<string>(CLAUSE_WORDS);
const CONTAINERS = new Set(["impl", "trait", "mod"]);
const NAMED = new Set(["fn", "struct", "enum", "trait", "mod", "type", "const", "static"]);
const KIND: Record<string, SymbolKind> = { fn: "function", struct: "struct", enum: "enum", trait: "trait", mod: "module", type: "type", const: "const", static: "static" };

function matchBrace(t: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < t.length; i++) {
    if (t[i].kind !== "punct") continue;
    if (t[i].text === "{") depth++;
    else if (t[i].text === "}" && --depth === 0) return i;
  }
  return t.length - 1;
}

/** Index of the `{` that opens an item's body, or -1 if the item ends at a `;`. Skips contract clause braces. */
function bodyOrEnd(t: Token[], from: number, hi: number): { open: number; semi: number } {
  let paren = 0;
  for (let i = from; i < hi; i++) {
    const tk = t[i];
    if (tk.kind !== "punct") continue;
    if (tk.text === "(" || tk.text === "[") paren++;
    else if (tk.text === ")" || tk.text === "]") paren--;
    else if (paren === 0 && tk.text === ";") return { open: -1, semi: i };
    else if (paren === 0 && tk.text === "{") {
      const p1 = t[i - 1], p2 = t[i - 2];
      const afterClause = (p1 && CLAUSES.has(p1.text)) || (p2 && CLAUSES.has(p2.text) && p1.kind === "ident");
      if (afterClause) { i = matchBrace(t, i); continue; }
      return { open: i, semi: -1 };
    }
  }
  return { open: -1, semi: hi - 1 };
}

function parseRange(t: Token[], lo: number, hi: number): Sym[] {
  const out: Sym[] = [];
  let i = lo;
  while (i < hi) {
    const tk = t[i];
    if (tk.kind !== "keyword") { i++; continue; }

    if (tk.text === "impl") {
      // Item position only: the previous token is not `:` , `(`, `->` or `<` (an `impl Trait` type).
      const prev = t[i - 1];
      if (prev && prev.kind === "punct" && [":", "(", ",", "<", ">", "&"].includes(prev.text)) { i++; continue; }
      const { open } = bodyOrEnd(t, i + 1, hi);
      if (open < 0) { i++; continue; }
      const header = t.slice(i + 1, open).filter((x) => x.text !== "where");
      const nameEnd = t.slice(i + 1, open).findIndex((x) => x.text === "where");
      const shown = (nameEnd < 0 ? header : t.slice(i + 1, i + 1 + nameEnd)).map((x) => x.text).join(" ").replace(/\s+([<>,:])/g, "$1");
      const close = matchBrace(t, open);
      out.push({ name: `impl ${shown}`.trim(), kind: "impl", start: tk.start, end: t[close].end,
        nameStart: tk.start, nameEnd: t[open - 1]?.end ?? tk.end, children: parseRange(t, open + 1, close) });
      i = close + 1; continue;
    }

    if (tk.text === "ghost") {
      const nxt = t[i + 1];
      if (nxt && nxt.kind === "ident") {
        const { open, semi } = bodyOrEnd(t, i + 2, hi);
        const end = open >= 0 ? matchBrace(t, open) : semi;
        out.push({ name: nxt.text, kind: "ghost", start: tk.start, end: t[end].end, nameStart: nxt.start, nameEnd: nxt.end, children: [] });
        i = end + 1; continue;
      }
      i++; continue;
    }

    if (NAMED.has(tk.text)) {
      const nm = t[i + 1];
      // `fn(u8)` pointer types, `const {}` blocks and `static ||` closures are not items.
      if (!nm || (nm.kind !== "ident" && !(nm.kind === "keyword" && nm.text === "Self"))) { i++; continue; }
      const kind = KIND[tk.text];
      const { open, semi } = bodyOrEnd(t, i + 2, hi);
      let end: number, children: Sym[] = [];
      if (open >= 0) {
        end = matchBrace(t, open);
        if (CONTAINERS.has(tk.text)) children = parseRange(t, open + 1, end);
      } else end = semi;
      // Include a leading `pub`, `unsafe`, `async`, `const` modifiers in the range.
      let s = i;
      while (s > lo && t[s - 1].kind === "keyword" && ["pub", "unsafe", "async", "extern", "const", "final"].includes(t[s - 1].text)) s--;
      out.push({ name: nm.text, kind, start: t[s].start, end: t[end].end, nameStart: nm.start, nameEnd: nm.end, children });
      i = end + 1; continue;
    }
    i++;
  }
  return out;
}

export function outline(src: string): Sym[] {
  const toks = lex(src).filter((x) => x.kind !== "comment");
  return parseRange(toks, 0, toks.length);
}

export function flatten(syms: Sym[]): Sym[] {
  return syms.flatMap((s) => [s, ...flatten(s.children)]);
}
