import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { parseOutput } from "../../src/diagnostics";

const fixture = (n: string) => fs.readFileSync(path.join(__dirname, "../../../test/fixtures", n), "utf8");

test("real proof-failure output becomes a positioned error with the goal", () => {
  const d = parseOutput(fixture("rejected-build.txt"), { workspaceRoot: "/ws" }).find((x) => x.source === "rattle")!;
  assert.equal(d.file, "/ws/rejected/src/lib.rt");
  assert.equal(d.line, 4);
  assert.match(d.message, /goal overflow_add-result/);
});

test("a successful build has no diagnostics", () => {
  assert.equal(parseOutput(fixture("ok-build.txt"), { workspaceRoot: "/ws" }).length, 0);
});
