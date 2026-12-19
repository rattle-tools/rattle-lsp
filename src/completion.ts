import { KEYWORDS, CLAUSE_WORDS, PRIMITIVE_TYPES, lex } from "./lexer";

export type Kind = "keyword" | "clause" | "type" | "name";
export interface Candidate { label: string; kind: Kind }

/** Candidates for a prefix: language words, plus identifiers seen in this document and in the workspace index. */
export function candidates(prefix: string, documentText: string, workspaceNames: Iterable<string>): Candidate[] {
  const seen = new Map<string, Candidate>();
  const add = (label: string, kind: Kind) => {
    if (label.startsWith(prefix) && label !== prefix && !seen.has(label)) seen.set(label, { label, kind });
  };
  for (const w of KEYWORDS) if (w !== "_") add(w, "keyword");
  for (const w of CLAUSE_WORDS) add(w, "clause");
  for (const w of PRIMITIVE_TYPES) add(w, "type");
  for (const t of lex(documentText)) if (t.kind === "ident") add(t.text, "name");
  for (const n of workspaceNames) add(n, "name");
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The identifier prefix that ends at `offset`. */
export function prefixAt(text: string, offset: number): string {
  let s = offset;
  while (s > 0 && /[A-Za-z0-9_]/.test(text[s - 1])) s--;
  return text.slice(s, offset);
}

/** The identifier that contains `offset`, if any. */
export function wordAt(text: string, offset: number): string | undefined {
  let s = offset, e = offset;
  while (s > 0 && /[A-Za-z0-9_]/.test(text[s - 1])) s--;
  while (e < text.length && /[A-Za-z0-9_]/.test(text[e])) e++;
  return e > s ? text.slice(s, e) : undefined;
}
