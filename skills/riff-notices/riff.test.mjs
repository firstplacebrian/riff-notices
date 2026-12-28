import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./riff.mjs", import.meta.url));
const list = ["alpha", "beta", "other"].map((threadId) => ({
  threadId,
  title: "Same visible name",
  status: "idle",
  projectId: "project-a",
}));

test("one announcement survives restarts without a second delivery or a wider audience", (t) => {
  const home = mkdtempSync(join(tmpdir(), "riff-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  function run(thread, args, rows = list, failure) {
    const result = spawnSync(process.execPath, [script, ...args], {
      encoding: "utf8",
      env: { ...process.env, RIFF_HOME: home, T3CODE_THREAD_ID: thread },
      input: JSON.stringify(rows),
    });
    if (failure) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, failure);
      return;
    }
    assert.equal(result.status, 0, result.stderr);
    return result.stdout ? JSON.parse(result.stdout) : null;
  }

  const announce = ["announce", "n1", "Check the migration.", "alpha", "beta"];
  const reply = ["reply", "n1", "r1", "One test failed."];
  const show = () => run("", ["show", "n1"]);
  run("", announce, [list[0]], /Missing/);
  run("", announce, [list[0], { ...list[1], projectId: "project-b" }], /one project/);
  run("", announce, [list[0], { ...list[1], archivedAt: "2026-01-01" }], /unavailable/);
  run("alpha", announce, list, /operator/);
  assert.equal(run("", announce).queued, 2);
  assert.equal(run("", announce).replay, true);
  run("", ["announce", "n1", "New message", "alpha", "beta"], list, /different/);
  run("", [...announce, "other"], list, /different/);
  assert.equal(run("other", ["turn"]), null);
  run("other", reply, list, /delivered/);
  run("alpha", reply, list, /delivered/);
  assert.deepEqual(
    show()[0].receipts.map((r) => r.received),
    [null, null],
  );

  assert.equal(run("alpha", ["turn"]).posts[0].body, announce[2]);
  const first = show()[0].receipts;
  assert.ok(first[0].received);
  assert.equal(first[1].received, null);
  assert.equal(run("alpha", reply).queued, 1);
  assert.equal(run("alpha", reply).replay, true);
  run("beta", reply, list, /different/);
  assert.equal(run("alpha", ["turn"]), null);
  assert.deepEqual(show()[0].receipts, first);
  run("beta", ["mode", "off"]);
  assert.equal(run("beta", ["turn"]), null);
  run("", ["announce", "n2", "Later", "beta"], list, /opted out/);
  run("beta", ["mode", "on"]);
  assert.deepEqual(
    run("beta", ["turn"]).posts.map((post) => post.id),
    ["n1", "r1"],
  );
  assert.equal(run("beta", ["turn"]), null);
  assert.equal(run("other", ["turn"]), null);
  assert.equal(show().length, 2);
  assert.ok(show().every((post) => post.receipts.every((r) => r.received)));
});
