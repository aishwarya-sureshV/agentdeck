import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { highlightCode } from "@lezer/highlight";
import type {
  UnifiedBlock,
  UnifiedLine,
} from "../../source-control/model/unifiedDiff";
import { languageForPath, syntaxTagHighlighter } from "./editorLanguage";

type DiffFile = {
  path: string;
  binary?: boolean;
  tooLarge?: boolean;
  blocks: readonly UnifiedBlock[];
};

export type SyntaxToken = {
  text: string;
  color?: string;
};

const MAX_DIFF_HIGHLIGHT_CHARS = 250_000;
const SYNTAX_TREE_BUDGET_MS = 100;
const CONTEXT_LINES = 200;

export function highlightSource(
  text: string,
  language: Extension | null,
): SyntaxToken[][] {
  if (!text) return [[]];
  if (!language) return unstyledLines(text);

  const state = EditorState.create({
    doc: text,
    extensions: [language],
  });
  const code = state.doc.toString();
  const tree =
    ensureSyntaxTree(state, state.doc.length, SYNTAX_TREE_BUDGET_MS) ??
    syntaxTree(state);
  const lines: SyntaxToken[][] = [[]];
  highlightCode(
    code,
    tree,
    syntaxTagHighlighter,
    (piece, color) => {
      if (!piece) return;
      lines[lines.length - 1]?.push({
        text: piece,
        ...(color ? { color } : {}),
      });
    },
    () => {
      lines.push([]);
    },
  );
  return lines;
}

export async function highlightDiffFile(
  file: DiffFile,
): Promise<Map<UnifiedLine, SyntaxToken[]>> {
  const map = new Map<UnifiedLine, SyntaxToken[]>();
  if (file.binary || file.tooLarge) return map;

  const lines = file.blocks.flatMap((block) =>
    block.lines.filter((line) => line.kind !== "hunk"),
  );
  const chars = lines.reduce((sum, line) => sum + line.text.length + 1, 0);
  // A huge diff (a big file shown whole) is parsed only around its changes,
  // each stretch on its own, so the changed lines still get colours.
  const segments =
    chars > MAX_DIFF_HIGHLIGHT_CHARS ? changedStretches(lines) : [lines];
  const language = await languageForPath(file.path);
  for (const segment of segments) highlightSegment(map, segment, language);
  return map;
}

/** Lines within `CONTEXT_LINES` of an added or deleted line, as runs. */
function changedStretches(lines: readonly UnifiedLine[]): UnifiedLine[][] {
  const near = new Uint8Array(lines.length);
  lines.forEach((line, index) => {
    if (line.kind !== "add" && line.kind !== "del") return;
    const end = Math.min(lines.length, index + CONTEXT_LINES + 1);
    for (let at = Math.max(0, index - CONTEXT_LINES); at < end; at++)
      near[at] = 1;
  });
  const stretches: UnifiedLine[][] = [];
  let chars = 0;
  lines.forEach((line, index) => {
    if (!near[index]) return;
    const last = stretches[stretches.length - 1];
    if (last && near[index - 1]) last.push(line);
    else stretches.push([line]);
    chars += line.text.length + 1;
  });
  // ponytail: a commit that rewrites a whole huge file stays plain.
  return chars > MAX_DIFF_HIGHLIGHT_CHARS ? [] : stretches;
}

function highlightSegment(
  map: Map<UnifiedLine, SyntaxToken[]>,
  lines: readonly UnifiedLine[],
  language: Extension | null,
) {
  const original = lines.filter((line) => line.kind !== "add");
  const current = lines.filter((line) => line.kind !== "del");
  const originalTokens = highlightSource(
    original.map((line) => line.text).join("\n"),
    language,
  );
  const currentTokens = highlightSource(
    current.map((line) => line.text).join("\n"),
    language,
  );
  assignLineTokens(
    map,
    original,
    originalTokens,
    (line) => line.kind === "del",
  );
  assignLineTokens(map, current, currentTokens, (line) => line.kind !== "del");
}

function assignLineTokens(
  map: Map<UnifiedLine, SyntaxToken[]>,
  lines: readonly UnifiedLine[],
  tokens: readonly SyntaxToken[][],
  take: (line: UnifiedLine) => boolean,
) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!take(line)) continue;
    const pieces = tokens[index];
    map.set(
      line,
      pieces && joinText(pieces) === line.text ? pieces : [{ text: line.text }],
    );
  }
}

function unstyledLines(text: string): SyntaxToken[][] {
  return text.split("\n").map((line) => (line ? [{ text: line }] : []));
}

function joinText(tokens: readonly SyntaxToken[]): string {
  return tokens.map((token) => token.text).join("");
}
