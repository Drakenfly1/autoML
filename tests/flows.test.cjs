const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync("web/flows.js", "utf8");
const { taskRuns, prefectData } = vm.runInNewContext(
  source + "\n;({taskRuns,prefectData})",
);
const events = [
  { ts: 1, state: "queued", step: "En attente" },
  { ts: 2, state: "running", step: "Préparation" },
  { ts: 2, state: "running", step: "Linéaire" },
  { ts: 3, state: "running", step: "Linéaire" },
];

test("An open trial has no end time and completed attempts remain selectable", () => {
  const view = {
    tasks: taskRuns(events),
    expanded: true,
    data: { created: 1 },
  };
  const run = prefectData(view, globalThis);
  assert.equal(run.end_time, null);
  assert.equal(run.nodes.size, 4);
  assert.equal(run.nodes.get("3").state_type, "RUNNING");
  assert.equal(run.nodes.get("3").parents[0].id, "2");
  assert.equal(run.nodes.get("2").children[0].id, "3");
  assert.equal(run.nodes.get("1").end_time.getTime(), 2000);
  view.expanded = false;
  const grouped = prefectData(view, globalThis);
  assert.equal(grouped.nodes.size, 3);
  assert.equal(grouped.nodes.get("2").start_time.getTime(), 2000);
  assert.equal(grouped.nodes.get("2").end_time, null);
  assert.equal(view.tasks[2].state, "done");
});

for (const [state, expected] of [
  ["cancelled", "CANCELLED"],
  ["failed", "FAILED"],
  ["done", "COMPLETED"],
]) {
  test("Terminal state " + state + " closes only the last task", () => {
    const tasks = taskRuns([...events, { state, ts: 5, step: "End" }]);
    const run = prefectData(
      { tasks, expanded: true, data: { created: 1 } },
      globalThis,
    );
    assert.equal(run.nodes.size, 4);
    assert.equal(run.nodes.get("2").state_type, "COMPLETED");
    assert.equal(run.nodes.get("3").state_type, expected);
    assert.equal(run.end_time.getTime(), 5000);
  });
}
