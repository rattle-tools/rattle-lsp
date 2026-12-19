import { test, before, after } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { spawn, ChildProcess } from "child_process";
import { pathToFileURL } from "url";
import { createMessageConnection, StreamMessageReader, StreamMessageWriter, MessageConnection } from "vscode-jsonrpc/node";

const root = path.resolve(__dirname, "../../..");
let work: string;
const procs: ChildProcess[] = [];

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), "rattle-lsp-"));
  fs.mkdirSync(path.join(work, "a/src"), { recursive: true });
  fs.mkdirSync(path.join(work, "rejected/src"), { recursive: true });
  fs.writeFileSync(path.join(work, "a/src/lib.rt"), "#[total]\npub fn larger(x: u8, y: u8) -> u8\n    ensures { result ≡ x }\n{\n    x\n}\n");
  fs.writeFileSync(path.join(work, "rejected/src/lib.rt"), "pub fn add(x: u8, y: u8) -> u8 { x + y }\n");
  fs.writeFileSync(path.join(work, "fake-build.sh"), `#!/bin/sh\ncat "${root}/test/fixtures/rejected-build.txt"\nexit 1\n`, { mode: 0o755 });
});
after(() => { for (const p of procs) p.kill(); fs.rmSync(work, { recursive: true, force: true }); });

async function start(initializationOptions?: object): Promise<{ c: MessageConnection; init: any; diags: Map<string, any[]> }> {
  const proc = spawn("node", [process.env.RATTLE_LSP_SERVER ?? path.join(root, "out/src/server.js"), "--stdio"]);
  procs.push(proc);
  const c = createMessageConnection(new StreamMessageReader(proc.stdout!), new StreamMessageWriter(proc.stdin!));
  const diags = new Map<string, any[]>();
  c.onNotification("textDocument/publishDiagnostics", (p: any) => { diags.set(p.uri, p.diagnostics); });
  c.onNotification("window/logMessage", () => {});
  c.listen();
  const init = await c.sendRequest("initialize", {
    processId: process.pid, rootUri: pathToFileURL(work).href,
    workspaceFolders: [{ uri: pathToFileURL(work).href, name: "w" }], capabilities: {}, initializationOptions,
  });
  await c.sendNotification("initialized", {});
  return { c, init, diags };
}
const open = (c: MessageConnection, file: string, text: string) =>
  c.sendNotification("textDocument/didOpen", { textDocument: { uri: pathToFileURL(file).href, languageId: "rattle", version: 1, text } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T | undefined, ms = 5000): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) { const v = f(); if (v !== undefined) return v; if (Date.now() > end) return undefined; await wait(50); }
}

test("advertises exactly the features it implements", async () => {
  const { c, init } = await start();
  const cap = init.capabilities;
  assert.equal(cap.documentSymbolProvider, true);
  assert.equal(cap.definitionProvider, true);
  assert.equal(cap.workspaceSymbolProvider, true);
  assert.ok(cap.completionProvider);
  assert.equal(cap.hoverProvider, undefined, "no hover: not implemented");
  assert.equal(cap.renameProvider, undefined, "no rename: not implemented");
  c.dispose();
});

test("document symbols give an outline", async () => {
  const { c } = await start();
  const file = path.join(work, "a/src/lib.rt");
  await open(c, file, fs.readFileSync(file, "utf8"));
  const syms: any[] = await c.sendRequest("textDocument/documentSymbol", { textDocument: { uri: pathToFileURL(file).href } });
  assert.deepEqual(syms.map((s) => s.name), ["larger"]);
  assert.equal(syms[0].range.start.line, 1);
  c.dispose();
});

test("completion offers language words and names from the workspace", async () => {
  const { c } = await start();
  const file = path.join(work, "b.rt");
  await open(c, file, "fn f() { la }\nre");
  const at = async (line: number, character: number) =>
    ((await c.sendRequest("textDocument/completion", { textDocument: { uri: pathToFileURL(file).href }, position: { line, character } })) as any[]).map((i) => i.label);
  assert.ok((await at(0, 11)).includes("larger"), "name from another file in the workspace index");
  assert.ok((await at(1, 2)).includes("requires"));
  c.dispose();
});

test("go to definition finds a function declared in another file", async () => {
  const { c } = await start();
  const file = path.join(work, "c.rt");
  await open(c, file, "fn g() { larger(1, 2); }");
  const locs: any[] = await c.sendRequest("textDocument/definition", { textDocument: { uri: pathToFileURL(file).href }, position: { line: 0, character: 11 } });
  assert.equal(locs.length, 1);
  assert.ok(locs[0].uri.endsWith("a/src/lib.rt"));
  assert.equal(locs[0].range.start.line, 1);
  c.dispose();
});

test("workspace symbol search", async () => {
  const { c } = await start();
  const syms: any[] = await c.sendRequest("workspace/symbol", { query: "arg" });
  assert.deepEqual(syms.map((s) => s.name), ["larger"]);
  c.dispose();
});

test("without a build command, saving runs nothing and publishes nothing", async () => {
  const { c, diags } = await start();
  const file = path.join(work, "rejected/src/lib.rt");
  await open(c, file, fs.readFileSync(file, "utf8"));
  await c.sendNotification("textDocument/didSave", { textDocument: { uri: pathToFileURL(file).href } });
  await wait(600);
  assert.equal(diags.size, 0);
  c.dispose();
});

test("with a build command, a save publishes the compiler's proof error at the right place", async () => {
  const { c, diags } = await start({ buildCommand: [path.join(work, "fake-build.sh")] });
  const file = path.join(work, "rejected/src/lib.rt");
  await open(c, file, fs.readFileSync(file, "utf8"));
  await c.sendNotification("textDocument/didSave", { textDocument: { uri: pathToFileURL(file).href } });
  const got = await until(() => diags.get(pathToFileURL(file).href));
  assert.ok(got && got.length >= 1, "diagnostic published for rejected/src/lib.rt");
  assert.equal(got[0].severity, 1);
  assert.equal(got[0].range.start.line, 4);
  assert.match(got[0].message, /goal overflow_add-result/);
  c.dispose();
});
