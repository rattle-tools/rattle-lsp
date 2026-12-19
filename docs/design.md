# Design note: what a Rattle language server can be built on

Investigated at upstream commit `3237c1496bb7566637d2bacf51c67d8c984d4e56` and with the community
0.1.0 toolchain, 2026-12-19.

## Findings
1. **No upstream language server for Rattle.** AnTT (the proof language) has one, `antt lsp`
   (diagnostics, semantic tokens, hover, go-to-definition, formatting; `antt/docs/tooling.md`). Rattle's
   `.rt` files have none and no editor grammar.
2. **The compiler is a batch tool.** `rattle --help` lists steps (`interface`, `mir`, `expand`,
   `contracts`, `theorem`, `typing`, `verdict`, `build`, ...) and options. There is no server mode and no
   option for JSON diagnostics. `build --incremental` and `--watch` rebuild but only print `ok` or
   `failed`, and `build` requires `--unproved`.
3. **Build outputs are undocumented binary.** `.rti`, `.rtc`, `.rto` and friends begin with a text header
   such as `rattle 178810e5606b0129 interface`, then binary data. There is no documented format and it is
   tied to a compiler hash.
4. **Errors are text on stderr**, rustc-like (`error: ...`, ` --> file:line:col`, goal details), wrapped
   in Bazel's `ERROR:` lines. Real examples are in `test/fixtures`.
5. **The parser exists only inside the compiler**, written in Rattle (`compiler/syntax`), with no
   library entry point we can call. The formatter uses it through Bazel.

## Consequences
- Semantic features (types, name resolution, contract and proof state, hover, rename) cannot be built
  honestly on what is available. Re-implementing Rattle's front end would be a large, error-prone project
  that would drift from upstream.
- What can be done today: a lexical outline, name-based navigation and completion, and build diagnostics
  parsed from text. That is what this server does, and the README says so.
- Diagnostics duplicate what rattle-vscode already does. The value of having them here is that any LSP
  client gets them.

## Open questions for later
- Would upstream add a machine-readable diagnostic format (JSON) or a library entry point? Without one,
  every tool parses text that can change.
- A `bazel build` per save is slow (minutes on a cold cache). `rattle build --unproved --watch` is fast but
  checks no proofs; using it for editor feedback would show errors but not proof failures, and needs a
  clear label so nobody mistakes it for verification.
- `antt lsp` could be proxied for `.antt` files once an `antt` binary is part of the toolchain release.
- The lexer should be checked against the compiler's lexer on a corpus, to find disagreements.
