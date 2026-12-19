import { test } from "node:test";
import * as assert from "node:assert/strict";
import { candidates, prefixAt, wordAt } from "../../src/completion";

test("offers language words for a prefix, without duplicates", () => {
  const labels = candidates("re", "fn f() {}", []).map((c) => c.label);
  assert.ok(labels.includes("requires") && labels.includes("return") && labels.includes("ref"));
  assert.equal(new Set(labels).size, labels.length);
});

test("offers identifiers from the document and from the workspace", () => {
  const labels = candidates("la", "fn larger() {} let layout = 1;", ["lazy_name"]).map((c) => c.label);
  assert.deepEqual(labels.sort(), ["larger", "layout", "lazy_name"]);
});

test("does not offer the prefix itself, nor words inside comments or strings", () => {
  const labels = candidates("sec", '// secret\nlet s = "second"; sector', []).map((c) => c.label);
  assert.deepEqual(labels, ["sector"]);
});

test("clause words and primitive types are classified", () => {
  const byLabel = Object.fromEntries(candidates("", "", []).map((c) => [c.label, c.kind]));
  assert.equal(byLabel["total_if"], "clause");
  assert.equal(byLabel["u8"], "type");
  assert.equal(byLabel["fn"], "keyword");
});

test("prefixAt and wordAt", () => {
  assert.equal(prefixAt("let value", 9), "value");
  assert.equal(wordAt("call foo_bar(1)", 7), "foo_bar");
  assert.equal(wordAt("a + b", 2), undefined);
});
