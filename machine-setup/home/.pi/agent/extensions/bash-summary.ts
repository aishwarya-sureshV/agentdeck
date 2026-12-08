/**
 * Bash Summary Extension for pi
 *
 * The built-in `bash` tool only takes `command`/`timeout`, so pi always
 * renders the raw shell command in full (see dist/core/tools/bash.js
 * formatBashCall). Claude Code's Bash tool instead has a `description`
 * field the model fills with a short, active-voice summary, and the UI
 * shows that instead of the raw command.
 *
 * This overrides the built-in `bash` tool to add the same `description`
 * field. Collapsed view shows the description; ctrl+o (pi's existing
 * "expand tools" toggle) reveals the full `$ <command>` line, same key
 * that already expands truncated output.
 *
 * Caveat: execution is re-created via createBashToolDefinition(cwd) with
 * default options, so a custom `shellPath` or `shellCommandPrefix` set in
 * settings.json is not inherited here.
 *
 * Place at ~/.pi/agent/extensions/bash-summary.ts (global) and run /reload.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createBashToolDefinition, keyHint } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Text } from "@earendil-works/pi-tui";

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export default function bashSummaryExtension(pi: ExtensionAPI) {
  pi.registerTool({
    name: "bash", // same name as built-in - overrides it
    label: "bash",
    description:
      "Execute a bash command in the current working directory. Returns stdout and stderr. " +
      "Also requires a short `description`: a 5-10 word, active-voice summary of what the " +
      "command does (e.g. \"List files in current directory\", \"Install package dependencies\"). " +
      "The description is shown in the UI in place of the raw command line.",
    promptGuidelines: [
      'Always set bash\'s `description` field: 5-10 words, active voice, no trailing period (e.g. "Show working tree status", not "This shows...").',
      "For bash commands that are hard to parse at a glance (pipes, obscure flags, chained commands), make `description` explain what happens, not just repeat the command.",
    ],
    parameters: Type.Object({
      command: Type.String({ description: "Bash command to execute" }),
      description: Type.String({
        description:
          "Short (5-10 word) active-voice summary of what this command does, shown in the UI instead of the raw command",
      }),
      timeout: Type.Optional(Type.Number({ description: "Timeout in seconds (optional, no default timeout)" })),
    }),

    async execute(toolCallId, params, signal, onUpdate, ctx: any) {
      // Delegate to pi's real bash implementation; only the schema/renderCall differ.
      const base = createBashToolDefinition(ctx.cwd);
      return base.execute(toolCallId, params as any, signal, onUpdate, ctx);
    },

    renderCall(args: any, theme: any, context: any) {
      const command = str(args?.command);
      const description = str(args?.description);
      const expanded = Boolean(context.expanded);

      const text = context.lastComponent instanceof Text ? context.lastComponent : new Text("", 0, 0);

      if (expanded || !description) {
        const shown = command || theme.fg("toolOutput", "...");
        text.setText(theme.fg("toolTitle", theme.bold(`$ ${shown}`)));
      } else {
        const hint = keyHint("app.tools.expand", "for command");
        text.setText(theme.fg("toolTitle", theme.bold(description)) + "  " + hint);
      }
      return text;
    },

    // No renderResult override - inherits the built-in bash output renderer
    // (truncation, duration, "Took Xs", etc.) automatically.
  });
}
