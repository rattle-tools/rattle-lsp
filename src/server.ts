import {
  createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind, InitializeParams, InitializeResult,
  CompletionItemKind, SymbolKind as LspSymbolKind, DocumentSymbol, SymbolInformation, Location, Range, Diagnostic,
  DiagnosticSeverity, CompletionItem,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { fileURLToPath, pathToFileURL } from "url";
import { outline, Sym, SymbolKind } from "./symbols";
import { candidates, prefixAt, wordAt, Kind } from "./completion";
import { Index } from "./workspace";
import { runBuild } from "./build";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const index = new Index();
let workspaceRoot: string | undefined;
let buildCommand: string[] = [];
let publishedFiles = new Set<string>();
/** LSP positions are unsigned 31-bit integers; a column this large means "to the end of the line". */
const END_OF_LINE = 2147483647;

const SYMBOL_KIND: Record<SymbolKind, LspSymbolKind> = {
  function: LspSymbolKind.Function, struct: LspSymbolKind.Struct, enum: LspSymbolKind.Enum, trait: LspSymbolKind.Interface,
  module: LspSymbolKind.Module, impl: LspSymbolKind.Class, const: LspSymbolKind.Constant, static: LspSymbolKind.Variable,
  type: LspSymbolKind.TypeParameter, ghost: LspSymbolKind.Property,
};
const COMPLETION_KIND: Record<Kind, CompletionItemKind> = {
  keyword: CompletionItemKind.Keyword, clause: CompletionItemKind.Keyword, type: CompletionItemKind.TypeParameter, name: CompletionItemKind.Text,
};

function readBuildCommand(opts: unknown): string[] {
  const c = (opts as { buildCommand?: unknown } | undefined)?.buildCommand;
  return Array.isArray(c) && c.every((x) => typeof x === "string") ? (c as string[]) : [];
}

connection.onInitialize((params: InitializeParams): InitializeResult => {
  workspaceRoot = params.workspaceFolders?.[0] ? fileURLToPath(params.workspaceFolders[0].uri) : params.rootUri ? fileURLToPath(params.rootUri) : undefined;
  buildCommand = readBuildCommand(params.initializationOptions);
  if (workspaceRoot) {
    const n = index.scan(workspaceRoot);
    connection.console.info(`indexed ${n} .rt files under ${workspaceRoot}`);
  }
  return {
    capabilities: {
      textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental, save: { includeText: false } },
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      definitionProvider: true,
      completionProvider: { triggerCharacters: [] },
    },
    serverInfo: { name: "rattle-lsp", version: "0.1.0" },
  };
});

connection.onDidChangeConfiguration((change) => {
  const s = (change.settings as { rattle?: unknown } | undefined)?.rattle;
  if (s !== undefined) buildCommand = readBuildCommand(s);
});

const toRange = (doc: TextDocument, start: number, end: number): Range => Range.create(doc.positionAt(start), doc.positionAt(end));
function toDocumentSymbol(doc: TextDocument, s: Sym): DocumentSymbol {
  return { name: s.name, kind: SYMBOL_KIND[s.kind], range: toRange(doc, s.start, s.end), selectionRange: toRange(doc, s.nameStart, s.nameEnd),
    children: s.children.map((c) => toDocumentSymbol(doc, c)) };
}

documents.onDidOpen((e) => index.set(fileURLToPath(e.document.uri), e.document.getText()));
documents.onDidChangeContent((e) => index.set(fileURLToPath(e.document.uri), e.document.getText()));

connection.onDocumentSymbol((p) => {
  const doc = documents.get(p.textDocument.uri);
  return doc ? outline(doc.getText()).map((s) => toDocumentSymbol(doc, s)) : [];
});

connection.onWorkspaceSymbol((p): SymbolInformation[] =>
  index.search(p.query).map(({ file, sym, text }) => {
    const doc = TextDocument.create(pathToFileURL(file).href, "rattle", 0, text);
    return { name: sym.name, kind: SYMBOL_KIND[sym.kind], location: Location.create(doc.uri, toRange(doc, sym.nameStart, sym.nameEnd)) };
  }));

// Name-based: every item with the same name, in the open documents and the workspace. Not scope-aware.
connection.onDefinition((p) => {
  const doc = documents.get(p.textDocument.uri);
  if (!doc) return [];
  const word = wordAt(doc.getText(), doc.offsetAt(p.position));
  if (!word) return [];
  return index.find(word).map(({ file, sym, text }) => {
    const d = TextDocument.create(pathToFileURL(file).href, "rattle", 0, text);
    return Location.create(d.uri, toRange(d, sym.nameStart, sym.nameEnd));
  });
});

connection.onCompletion((p): CompletionItem[] => {
  const doc = documents.get(p.textDocument.uri);
  if (!doc) return [];
  const text = doc.getText();
  const prefix = prefixAt(text, doc.offsetAt(p.position));
  return candidates(prefix, text, index.names()).map((c) => ({ label: c.label, kind: COMPLETION_KIND[c.kind], detail: c.kind === "name" ? "name in this workspace" : c.kind }));
});

// Diagnostics: only when a build command is configured, on save, one build at a time.
let building = false, again = false;
async function build(): Promise<void> {
  if (buildCommand.length === 0 || !workspaceRoot) return;
  if (building) { again = true; return; }
  building = true;
  try {
    connection.console.info(`build: ${buildCommand.join(" ")}`);
    const result = await runBuild(buildCommand, workspaceRoot);
    const byFile = new Map<string, Diagnostic[]>();
    for (const d of result.diagnostics) {
      const list = byFile.get(d.file) ?? [];
      list.push({ range: Range.create(d.line, d.column, d.line, END_OF_LINE), message: d.message, source: d.source,
        severity: d.severity === "error" ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning });
      byFile.set(d.file, list);
    }
    for (const f of publishedFiles) if (!byFile.has(f)) void connection.sendDiagnostics({ uri: pathToFileURL(f).href, diagnostics: [] });
    for (const [f, diagnostics] of byFile) void connection.sendDiagnostics({ uri: pathToFileURL(f).href, diagnostics });
    publishedFiles = new Set(byFile.keys());
  } catch (e) {
    connection.console.error(`build failed to run: ${e}`);
  } finally {
    building = false;
    if (again) { again = false; void build(); }
  }
}
documents.onDidSave(() => void build());

documents.listen(connection);
connection.listen();
