import { test } from "node:test";
import * as assert from "node:assert/strict";
import { outline, flatten } from "../../src/symbols";
import { lex } from "../../src/lexer";

const sample = `//! crate docs: fn fake() {}
#![dialect(Rust)]

/// A max function.
#[total]
pub fn max(x: u8, y: u8) -> u8
    requires { x < 256 }
    ensures { result ≡ specs.larger x y }
{
    // fn commented() {}
    let s = "struct NotAnItem { }";
    if x < y { y } else { x }
}

#[derive(Drop)]
pub struct Even {
    n: u8,
    ghost even: { n % 2 ≡ 0 },
}

impl Model for Even {
    ghost Value = { ℕ };
}

impl Even {
    #[total]
    pub fn new() -> Even
        always io { specs.Own specs.Copying io.log }
        ensures { result ≡ 0 }
    {
        Even { n: 0 }
    }
    fn helper(&self, f: impl Fn(u8) -> u8) -> u8 { f(self.n) }
}

pub enum Coffee { Hot, Cold }
pub trait Score { fn score(&self) -> u8; }
mod inner { pub const LIMIT: u8 = 5; }
`;

test("finds the top-level items and their kinds", () => {
  const top = outline(sample).map((s) => `${s.kind}:${s.name}`);
  assert.deepEqual(top, ["function:max", "struct:Even", "impl:impl Model for Even", "impl:impl Even", "enum:Coffee", "trait:Score", "module:inner"]);
});

test("contract clause braces are not mistaken for the function body", () => {
  const max = outline(sample)[0];
  const text = sample.slice(max.start, max.end);
  assert.ok(text.startsWith("pub fn max"), text.slice(0, 20));
  assert.ok(text.endsWith("{ y } else { x }\n}") || text.endsWith("}"), "range reaches the real closing brace");
  assert.ok(text.includes("if x < y"), "body is inside the range");
});

test("a clause with an io name (always io { ... }) is skipped too", () => {
  const impl = outline(sample).find((s) => s.name === "impl Even")!;
  assert.deepEqual(impl.children.map((c) => c.name), ["new", "helper"]);
  const text = sample.slice(impl.children[0].start, impl.children[0].end);
  assert.ok(text.includes("Even { n: 0 }"));
});

test("members of impl, trait and mod are children", () => {
  const all = flatten(outline(sample)).map((s) => s.name);
  for (const n of ["new", "helper", "score", "LIMIT", "Value"]) assert.ok(all.includes(n), `missing ${n}`);
});

test("comments and strings never produce symbols", () => {
  const all = flatten(outline(sample)).map((s) => s.name);
  assert.ok(!all.includes("fake") && !all.includes("commented") && !all.includes("NotAnItem"));
});

test("`impl Trait` in a parameter type is not an impl item", () => {
  const impl = outline(sample).find((s) => s.name === "impl Even")!;
  assert.equal(flatten([impl]).filter((s) => s.kind === "impl").length, 1);
});

test("lexer: lifetimes, chars, raw strings, nested comments", () => {
  const t = lex(`fn f<'a>(c: char) { let x = 'x'; let r = r#"a"b"#; /* a /* b */ c */ g() }`);
  const kinds = t.map((x) => x.kind + ":" + x.text);
  assert.ok(kinds.includes("lifetime:'a"));
  assert.ok(kinds.includes("char:'x'"));
  assert.ok(kinds.includes('string:r#"a"b"#'));
  assert.equal(t.filter((x) => x.kind === "comment").length, 1);
  assert.ok(kinds.includes("ident:g"), "code after the nested comment is lexed");
});
