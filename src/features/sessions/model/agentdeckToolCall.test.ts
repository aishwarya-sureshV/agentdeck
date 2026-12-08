import { describe, expect, it } from "vitest";
import type { Block } from "./session";
import { agentDeckToolCall, agentDeckWorkSummary } from "./agentdeckToolCall";

function shell(text: string): Block {
  return { id: text, role: "tool", text, tool: { kind: "shell" } };
}

describe("AgentDeck CLI tool calls", () => {
  it("recognizes app actions with absolute, quoted, or bare executables", () => {
    expect(
      agentDeckToolCall(
        shell(
          "/repo/target/debug/AgentDeck.app/Contents/MacOS/agentdeck app notes.list --json '{}'",
        ),
      )?.label,
    ).toBe("List notes");
    expect(
      agentDeckToolCall(
        shell(
          "'/Applications/AgentDeck App/agentdeck' app folders.move --input -",
        ),
      )?.label,
    ).toBe("Move a session");
    expect(
      agentDeckToolCall(
        shell('"C:\\Program Files\\AgentDeck\\agentdeck.exe" app notes.list'),
      )?.label,
    ).toBe("List notes");
    expect(agentDeckToolCall(shell("agentdeck app --help"))?.label).toBe(
      "View CLI commands",
    );
    expect(
      agentDeckToolCall(shell("agentdeck app sessions.read --json '{}'"))?.label,
    ).toBe("Read a session");
    expect(
      agentDeckToolCall(shell("agentdeck app sessions.send --json '{}'"))?.label,
    ).toBe("Continue a session");
    expect(
      agentDeckToolCall(shell("agentdeck app sessions.draft --json '{}'"))?.label,
    ).toBe("Save a draft");
    for (const [action, label] of [
      ["sessions.stop", "Stop a session"],
      ["sessions.archive", "Archive a session"],
      ["sessions.delete", "Delete a session"],
    ]) {
      expect(
        agentDeckToolCall(shell(`agentdeck app ${action} --json '{}'`))?.label,
      ).toBe(label);
    }
    expect(
      agentDeckToolCall(shell("agentdeck app notes.write --input -"))?.label,
    ).toBe("Write a note");
    expect(
      agentDeckToolCall({
        id: "generic",
        role: "tool",
        text: "Run command:",
        tool: { kind: "other", title: "agentdeck app sessions.start" },
      })?.label,
    ).toBe("Start a session");
    expect(
      agentDeckToolCall({
        id: "codex-action",
        role: "tool",
        text: "List",
        tool: {
          kind: "execute",
          preview: { kind: "shell", title: "agentdeck app notes.list" },
        },
      })?.label,
    ).toBe("List notes");
  });

  it("does not restyle unrelated commands or text mentioning the CLI", () => {
    expect(
      agentDeckToolCall(shell("echo agentdeck app notes.list")),
    ).toBeUndefined();
    expect(agentDeckToolCall(shell("agentdeck control list"))).toBeUndefined();
    expect(
      agentDeckToolCall({
        id: "prose",
        role: "assistant",
        text: "agentdeck app notes.list",
      }),
    ).toBeUndefined();
  });

  it("does not compact compound shell commands or hide a longer shell preview", () => {
    for (const command of [
      "agentdeck app notes.list && echo extra",
      "agentdeck app notes.list; echo extra",
      "agentdeck app notes.list | cat",
      "agentdeck app notes.list\necho extra",
      "agentdeck app notes.list --json \"$(echo extra)\"",
    ]) {
      expect(agentDeckToolCall(shell(command))).toBeUndefined();
    }
    expect(
      agentDeckToolCall({
        id: "short-title",
        role: "tool",
        text: "agentdeck app notes.list",
        tool: {
          kind: "shell",
          title: "agentdeck app notes.list",
          preview: {
            kind: "shell",
            title: "agentdeck app notes.list && echo extra",
          },
        },
      }),
    ).toBeUndefined();
    expect(
      agentDeckToolCall(
        shell("agentdeck app sessions.send --json '{\"prompt\":\"a; b\"}'"),
      )?.command,
    ).toBe("agentdeck app sessions.send --json '{\"prompt\":\"a; b\"}'");
  });

  it("names a group only when all its tool calls use AgentDeck", () => {
    const calls = [
      shell("agentdeck app --help"),
      shell("agentdeck app notes.list"),
    ];
    expect(agentDeckWorkSummary(calls, true)).toBe("Using AgentDeck");
    expect(agentDeckWorkSummary(calls, false)).toBe("Used AgentDeck");
    expect(
      agentDeckWorkSummary([...calls, shell("git status")], true),
    ).toBeUndefined();
  });
});
