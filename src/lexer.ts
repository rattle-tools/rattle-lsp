// A small lexer for Rattle source. It only has to be right about the things that matter for a lexical
// outline: where comments, strings and characters are, and what the identifiers and braces are.
// Keywords follow rattle/compiler/syntax/src/keyword.rt (upstream commit 3237c14).

export const KEYWORDS = [
  "_", "as", "break", "continue", "else", "ensures", "false", "fn", "if", "let", "loop", "mut", "pub",
  "requires", "return", "true", "use", "while", "Self", "abstract", "async", "await", "become", "box",
  "const", "crate", "do", "dyn", "enum", "extern", "final", "for", "gen", "ghost", "impl", "in", "macro",
  "match", "mod", "move", "override", "priv", "ref", "self", "static", "struct", "super", "trait", "try",
  "type", "typeof", "unsafe", "unsized", "virtual", "where", "yield",
] as const;
const KEYWORD_SET = new Set<string>(KEYWORDS);

/** Words that start a contract clause; contextual, not keywords (except requires/ensures). */
export const CLAUSE_WORDS = ["requires", "ensures", "always", "total_if", "panics_only_if"] as const;
export const PRIMITIVE_TYPES = ["u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64", "bool", "char", "str"] as const;

export type TokenKind = "ident" | "keyword" | "punct" | "string" | "char" | "number" | "lifetime" | "comment";

export interface Token {
  kind: TokenKind;
  text: string;
  /** Offsets into the source, half-open. */
  start: number;
  end: number;
}

const isIdStart = (c: string) => /[A-Za-z_]/.test(c);
const isIdPart = (c: string) => /[A-Za-z0-9_]/.test(c);

export function lex(src: string): Token[] {
  const out: Token[] = [];
  const n = src.length;
  let i = 0;
  const push = (kind: TokenKind, start: number, end: number) => out.push({ kind, text: src.slice(start, end), start, end });

  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }

    // Comments (block comments nest).
    if (c === "/" && src[i + 1] === "/") {
      const s = i; while (i < n && src[i] !== "\n") i++;
      push("comment", s, i); continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const s = i; let depth = 0;
      while (i < n) {
        if (src[i] === "/" && src[i + 1] === "*") { depth++; i += 2; }
        else if (src[i] === "*" && src[i + 1] === "/") { depth--; i += 2; if (depth === 0) break; }
        else i++;
      }
      push("comment", s, i); continue;
    }

    // Raw strings: r"..." r#"..."# (optionally b-prefixed).
    const raw = /^b?r(#*)"/.exec(src.slice(i, i + 40));
    if (raw && (i === 0 || !isIdPart(src[i - 1]))) {
      const s = i; const close = '"' + raw[1];
      const e = src.indexOf(close, i + raw[0].length);
      i = e < 0 ? n : e + close.length;
      push("string", s, i); continue;
    }
    if (c === '"' || (c === "b" && src[i + 1] === '"' && (i === 0 || !isIdPart(src[i - 1])))) {
      const s = i; i += c === '"' ? 1 : 2;
      while (i < n && src[i] !== '"') { if (src[i] === "\\") i++; i++; }
      i = Math.min(n, i + 1);
      push("string", s, i); continue;
    }

    // Character literal or lifetime.
    if (c === "'" || (c === "b" && src[i + 1] === "'" && (i === 0 || !isIdPart(src[i - 1])))) {
      const s = i; const q = c === "'" ? i : i + 1;
      const ch = /^'(?:[^'\\\n]|\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}|[nrt0\\'"]))'/.exec(src.slice(q, q + 14));
      if (ch) { i = q + ch[0].length; push("char", s, i); continue; }
      if (c === "'" && isIdStart(src[i + 1] ?? "")) {
        i++; while (i < n && isIdPart(src[i])) i++;
        push("lifetime", s, i); continue;
      }
    }

    if (isIdStart(c)) {
      const s = i; i++; while (i < n && isIdPart(src[i])) i++;
      const text = src.slice(s, i);
      push(KEYWORD_SET.has(text) ? "keyword" : "ident", s, i); continue;
    }
    if (/[0-9]/.test(c)) {
      const s = i; i++; while (i < n && /[0-9A-Za-z_.]/.test(src[i]) && !(src[i] === "." && src[i + 1] === ".")) i++;
      push("number", s, i); continue;
    }
    push("punct", i, i + 1); i++;
  }
  return out;
}
