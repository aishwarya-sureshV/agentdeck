import assert from "node:assert/strict";
import { test } from "node:test";
import { commandChoices, displayArgs, itemSummary, shellCommand, threadAction, toolFor } from "../src/items.ts";

test("threadAction maps pi branches onto Codex threads", () => {
  const last = new Map<string, string | undefined>([["t1", "turn3"]]);
  assert.deepEqual(threadAction(undefined, last), { kind: "start" });
  assert.deepEqual(threadAction({ threadId: "t1", turnId: "turn3" }, last), { kind: "continue", threadId: "t1" });
  // pi /tree or /fork moved back to an older turn: fork there instead of rewriting the thread
  assert.deepEqual(threadAction({ threadId: "t1", turnId: "turn1" }, last), { kind: "fork", threadId: "t1", turnId: "turn1" });
  // thread not open in this app-server (pi restarted, /resume): resume first
  assert.deepEqual(threadAction({ threadId: "t9", turnId: "x" }, last), { kind: "resume", threadId: "t9" });
});

test("tool names and the argument open-tui shows", () => {
  assert.equal(toolFor("commandExecution").name, "shell");
  assert.equal(toolFor("fileChange").name, "apply_patch");
  assert.equal(toolFor("somethingNew").name, "codex_item");
  assert.deepEqual(displayArgs({ type: "commandExecution", command: "ls -la" }), { command: "ls -la" });
  assert.deepEqual(displayArgs({ type: "fileChange", changes: [{ path: "a.ts" }, { path: "b.ts" }] }), { path: "a.ts, b.ts" });
  assert.deepEqual(displayArgs({ type: "mcpToolCall", server: "gh", tool: "search" }), { command: "gh.search" });
});

test("summaries", () => {
  assert.equal(itemSummary({ type: "commandExecution", exitCode: 0, durationMs: 1500 }, ""), "Exit 0 · ran 1.5s");
  assert.equal(itemSummary({ type: "commandExecution", exitCode: 0, durationMs: 3 }, ""), "Exit 0");
  assert.equal(itemSummary({ type: "commandExecution", status: "declined" }, ""), "Declined");
  const diff = "--- a/x\n+++ b/x\n@@\n-old\n+new\n+more";
  assert.equal(itemSummary({ type: "fileChange", changes: [{ path: "x", diff }] }, ""), "+2 −1 in 1 file");
});

test("command approval choices match Codex's order and wire values", () => {
  const plain = commandChoices({});
  assert.deepEqual(plain.map((c) => c.decision), ["accept", "acceptForSession", "decline", "cancel"]);
  const amend = commandChoices({ proposedExecpolicyAmendment: ["npm", "test"] });
  assert.match(amend[1].label, /npm test/);
  assert.deepEqual(amend[1].decision, { acceptWithExecpolicyAmendment: { execpolicy_amendment: ["npm", "test"] } });
});

test("shell wrapper is stripped like Codex's UI", () => {
  assert.equal(shellCommand("/bin/zsh -lc 'cat app.py'"), "cat app.py");
  assert.equal(shellCommand(`/bin/zsh -lc "python3 -c 'print(1)'"`), "python3 -c 'print(1)'");
  assert.equal(shellCommand("/bin/bash -lc ls"), "ls");
  assert.equal(shellCommand("/bin/zsh -lc 'echo it'\\''s'"), "echo it's");
  assert.equal(shellCommand("git status"), "git status");
});

test("revertTurns: adversarial branches", async () => {
  const { revertTurns } = await import("../src/items.ts");
  const T = "codex-turn";
  let n = 0;
  const user = (content: any) => ({ type: "message", id: `u${++n}`, parentId: `p${n}`, message: { role: "user", content } });
  const turn = (turnId: string, extra: any = {}) => ({ type: "custom", customType: T, data: { threadId: "th", turnId, ...extra } });
  const asst = { type: "message", message: { role: "assistant", content: [] } };
  const ids = (b: any[]) => revertTurns(b, T).map((t) => `${t.label}:${t.turnId}`);

  assert.deepEqual(ids([]), []);
  assert.deepEqual(ids([user("a"), asst, turn("t1"), user("b"), asst, turn("t2")]), ["a:t1", "b:t2"]);
  // review turn in the middle, first and last: skipped, and its "Review …" message never pairs with the next turn
  assert.deepEqual(ids([user("Review x"), turn("r0", { review: true }), user("a"), turn("t1"), user("Review y"), turn("r1", { review: true }), user("b"), turn("t2"), user("Review z"), turn("r2", { review: true })]), ["a:t1", "b:t2"]);
  // two reviews in a row
  assert.deepEqual(ids([user("Review 1"), turn("r1", { review: true }), user("Review 2"), turn("r2", { review: true }), user("c"), turn("t3")]), ["c:t3"]);
  // turn entry with no user message before it (spontaneous goal turn) is not revertible and doesn't steal the next message
  assert.deepEqual(ids([turn("g1"), user("d"), turn("t4")]), ["d:t4"]);
  // a message that never became a Codex turn (aborted early): label is what Codex got, revert goes before both
  const lost = revertTurns([user("lost"), user("e"), turn("t5")], T)[0];
  assert.equal(lost.label, "e");
  assert.equal(lost.parentId, `p${n - 1}`);
  // image-only, whitespace and long messages
  assert.deepEqual(ids([user([{ type: "image" }]), turn("t6")]), ["(image):t6"]);
  assert.equal(revertTurns([user("  a\n\n b  "), turn("t7")], T)[0].label, " a b ");
  assert.equal(revertTurns([user("x".repeat(200)), turn("t8")], T)[0].label.length, 70);
  // malformed entries are ignored, other custom entries don't break pairing
  assert.deepEqual(ids([user("f"), { type: "custom", customType: "codex-steer", data: {} }, turn("t9"), user("g"), { type: "custom", customType: T, data: null }, user("h"), turn("t10")]), ["f:t9", "h:t10"]);
  // pairing keeps parentId so navigateTree goes to just before the message
  assert.equal(revertTurns([user("i"), turn("t11")], T)[0].parentId, `p${n}`);
});

test("displayArgs falls back to the item type for items it doesn't know", () => {
  assert.deepEqual(displayArgs({ type: "sleep" }), { command: "sleep" });
  assert.deepEqual(displayArgs({}), { command: "item" });
});
