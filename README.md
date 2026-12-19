# rattle-lsp

Unofficial language server for [Rattle](https://github.com/anthropics/rattle) (`.rt` files). Not affiliated
with Anthropic. Early version, not production ready.

**It is a lexical server.** It reads tokens, not syntax trees or types, and it does not run Rattle's
compiler to analyse your code. Upstream provides no language server, no analysis API and no
machine-readable diagnostics for Rattle, so anything semantic (types, scopes, contracts, proof state) is
not available. See [docs/design.md](docs/design.md) for what was investigated.

## What it does

| Feature | How | Tested |
|---|---|---|
| Document outline (`textDocument/documentSymbol`) | token scan for `fn`, `struct`, `enum`, `trait`, `impl`, `mod`, `type`, `const`, `static`, `ghost`; contract clause braces are skipped | unit and end-to-end |
| Workspace symbols | the same scan over every `.rt` file under the workspace (skips `.git`, `node_modules`, `bazel-*`; up to 2000 files) | end-to-end |
| Go to definition | **by name**: every item with that name in the workspace. Not scope-aware, can return several results or the wrong one | end-to-end |
| Completion | keywords (upstream's list), contract clause words, primitive types, identifiers from the document and the workspace. Not type-aware | unit and end-to-end |
| Diagnostics | **opt-in**: on save, runs your build command and turns the compiler's and Bazel's errors into diagnostics | end-to-end with a fake build script printing real captured compiler output |

Not implemented, and not advertised to clients: hover, rename, references, formatting, semantic tokens,
signature help, code actions, AnTT support (upstream has its own `antt lsp` for `.antt` files).

## Use

```sh
npm ci && npm run package       # writes dist/server.js (Node 20 or newer)
node dist/server.js --stdio
```

Diagnostics run only when you configure a build command, because a build executes the project's build
files and the Rattle compiler, which upstream says must not be used on untrusted code:

```json
{ "initializationOptions": { "buildCommand": ["bazel", "build", "//..."] } }
```

The command runs in the workspace folder after each save, one at a time, and the compiler's errors for that
build replace the previous ones. The command must not skip proofs (do not use `--unproved`).

Editor configuration is the usual "start this command over stdio for `rattle` files". It has been tested
with a scripted LSP client only, not yet with a real editor. The VS Code extension
[rattle-vscode](https://github.com/rattle-tools/rattle-vscode) does not use this server yet.

## Develop

```sh
npm ci
npm run lint && npm test          # 21 tests, including the server over stdio
npm run test:bundle               # the same end-to-end tests against dist/server.js
```

License: Apache-2.0 (see [NOTICE](NOTICE)).
