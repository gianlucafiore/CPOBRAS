import test from "node:test";
import assert from "node:assert/strict";
import { createCollaboration, mayEdit } from "../src/services/collaboration.js";
import { createRemoteInvoke } from "../src/services/remote-workspace.js";

function workspace(state, nativeInvoke, refresh = () => {}) {
  return createCollaboration({
    state, nativeInvoke, refresh, canRefresh: () => true, render() {},
    root: { querySelectorAll: () => [] }, window: {}, document: {},
  });
}

test("cached editors cannot write and a delayed status cannot replace a newer project", async () => {
  const first = Promise.withResolvers(), calls = [];
  const state = {
    remoteProject: { id: "sub", revision: "v", editors: ["budget"], data: { project: { id: "old" } } },
  };
  const native = async (command, args) => {
    calls.push([command, args]);
    return args.id ? first.promise : { active: false };
  };
  const live = workspace(state, native);
  live.enter("old");
  await live.tick();
  assert.equal(mayEdit(state, "budget"), false);
  await assert.rejects(createRemoteInvoke(native, state, live)("add_estimate_line", { estimateId: "budget" }));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].request, { action: "status", revision: "v" });
  state.remoteProject = null;
  await live.enter("new");
  first.resolve({ active: true, editors: ["budget"] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.live.active, false);
  assert.equal(calls.length, 2);
  assert.equal(live.handles("add_estimate_line"), false);
});

test("the owner reloads changes by other editors after closing a simultaneous edit", async () => {
  const state = { projectId: "home" }, requests = [];
  const resource = "line:draft:1";
  let generation = 1, refreshes = 0;
  const live = workspace(state, async (command, { request }) => {
    assert.equal(command, "p2p_live");
    requests.push(request);
    if (request.action === "apply") generation++;
    return {
      active: true, generation, editors: ["budget"],
      lease: request.action === "acquire" ? "token" : undefined,
      result: request.action === "apply" ? { id: "1" } : undefined,
    };
  }, () => { refreshes++; });
  await live.enter("home");
  await live.acquire(resource);
  assert.equal(requests.at(-1).generation, 1);
  assert.equal(Object.hasOwn(state.live, "lease"), false);
  generation++;
  await live.tick();
  const result = await live.apply("update_estimate_line", { estimateId: "draft", lineId: "1" });
  assert.equal(requests.at(-1).lease, "token");
  assert.deepEqual(result, { id: "1" });
  assert.equal(Object.hasOwn(state.live, "result"), false);
  await live.tick();
  assert.equal(refreshes, 0);
  await live.release(resource);
  await live.tick();
  assert.equal(refreshes, 1);
  await live.acquire(resource);
  assert.equal(requests.at(-1).generation, 3);
  await live.leave();
  assert.deepEqual(requests.at(-1), { action: "release", resource, lease: "token" });
});

test("window close waits for an outstanding release, even if the owner disconnected", async () => {
  const state = { projectId: "home" }, acknowledged = Promise.withResolvers();
  const live = workspace(state, async (_, { request }) =>
    request.action === "release" ? acknowledged.promise :
      { active: true, generation: 1, lease: "token" });
  await live.enter("home");
  await live.acquire("project_data");
  void live.release("project_data");
  let closed = false;
  const closing = live.leave().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  acknowledged.reject(new Error("offline"));
  await closing;
  assert.equal(closed, true);
  assert.equal(state.live, null);
});
