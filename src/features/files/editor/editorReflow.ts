import { getIndentUnit } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { INDENT_EXTRA_PX } from "./editorMetrics";

/**
 * Reflow: a line too long for the pane is shown broken at its commas,
 * brackets, `=>` and `? :`, the way a formatter would lay it out. Display
 * only: the file's text never changes, line numbers stay logical, and copy
 * gives the original line. Anything still too long soft-wraps as before.
 */

/** Where to break: `text[from, to)` (blank or empty) becomes a new row `depth` steps in. */
export type ReflowBreak = { from: number; to: number; depth: number };

const OPEN = "([{";
const CLOSE = ")]}";

export function reflowBreaks(
  text: string,
  width: number,
  step: number,
  baseIndent = 0,
): ReflowBreak[] {
  if (text.length + baseIndent <= width) return [];
  const code = codeMask(text);
  const match = matchBrackets(text, code);
  const breaks: ReflowBreak[] = [];
  const end = trimEnd(text, text.length);

  const skipSpace = (i: number) => {
    while (i < text.length && text[i] === " ") i++;
    return i;
  };
  const breakAt = (from: number, depth: number) => {
    breaks.push({ from, to: skipSpace(from), depth });
  };
  // Top-level positions of `needle` in [a, b), stepping over bracket groups.
  const topLevel = (a: number, b: number, test: (i: number) => boolean) => {
    const found: number[] = [];
    for (let i = a; i < b; i++) {
      if (!code[i]) continue;
      if (OPEN.includes(text[i]) && match.has(i)) {
        i = match.get(i)!;
        continue;
      }
      if (test(i)) found.push(i);
    }
    return found;
  };

  const layout = (a: number, b: number, depth: number) => {
    a = skipSpace(a);
    b = trimEnd(text, b);
    if (b - a + baseIndent + depth * step <= width) return;

    // `(args) => body`: the body moves to its own row.
    const arrow = topLevel(a, b, (i) => i + 4 <= b && text.startsWith(" => ", i))[0];
    if (arrow !== undefined && !OPEN.includes(text[skipSpace(arrow + 4)] ?? "{")) {
      breakAt(arrow + 3, depth + 1);
      layout(a, arrow + 3, depth);
      layout(arrow + 4, b, depth + 1);
      return;
    }

    // `cond ? a : b`: each branch on its own row.
    const question = topLevel(a, b, (i) => i + 3 <= b && text.startsWith(" ? ", i))[0];
    const colon =
      question === undefined
        ? undefined
        : topLevel(question + 3, b, (i) => i + 3 <= b && text.startsWith(" : ", i))[0];
    if (question !== undefined && colon !== undefined) {
      breakAt(question, depth + 1);
      breakAt(colon, depth + 1);
      layout(a, question, depth);
      layout(question + 1, colon, depth + 1);
      layout(colon + 1, b, depth + 1);
      return;
    }

    // Otherwise open the biggest bracket group: one item per row.
    let group: [number, number] | undefined;
    for (let i = a; i < b; i++) {
      if (code[i] && OPEN.includes(text[i]) && match.has(i)) {
        const close = match.get(i)!;
        if (close > b) break;
        if (close - i > 1 && (!group || close - i > group[1] - group[0])) group = [i, close];
        i = close;
      }
    }
    if (!group) return;
    // Hug a trailing object or callback: `fetch(url, {` stays on one row.
    for (;;) {
      const [open, close] = group;
      const commas = topLevel(open + 1, close, (i) => text[i] === ",");
      const lastStart = skipSpace(commas.length ? commas[commas.length - 1] + 1 : open + 1);
      const inner = match.get(lastStart);
      if (
        inner !== undefined &&
        OPEN.includes(text[lastStart]) &&
        trimEnd(text, close) === inner + 1 &&
        lastStart - open < width / 2
      ) {
        group = [lastStart, inner];
        continue;
      }
      break;
    }
    const [open, close] = group;
    if (trimEnd(text, close) <= skipSpace(open + 1)) return;
    const commas = topLevel(open + 1, close, (i) => text[i] === ",");
    breakAt(open + 1, depth + 1);
    let itemStart = open + 1;
    for (const comma of commas) {
      if (skipSpace(comma + 1) >= close) break; // trailing comma
      breakAt(comma + 1, depth + 1);
      layout(itemStart, comma + 1, depth + 1);
      itemStart = comma + 1;
    }
    layout(itemStart, close, depth + 1);
    const lastText = trimEnd(text, close);
    breaks.push({ from: lastText, to: close, depth });
    layout(a, open + 1, depth);
    layout(close, b, depth);
  };

  layout(0, end, 0);
  return breaks.sort((x, y) => x.from - y.from);
}

function trimEnd(text: string, b: number): number {
  while (b > 0 && text[b - 1] === " ") b--;
  return b;
}

/** True where a character is code, false inside strings and line comments. */
function codeMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(true);
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      mask[i] = false;
      if (c === "\\") mask[++i] = false;
      else if (c === quote) quote = "";
    } else if (c === "'" || c === '"' || c === "`") {
      quote = c;
      mask[i] = false;
    } else if (c === "/" && text[i + 1] === "/" && (i === 0 || text[i - 1] === " ")) {
      mask.fill(false, i);
      break;
    }
  }
  return mask;
}

function matchBrackets(text: string, code: boolean[]): Map<number, number> {
  const match = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (!code[i]) continue;
    if (OPEN.includes(text[i])) stack.push(i);
    else if (CLOSE.includes(text[i])) {
      const open = stack.pop();
      if (open !== undefined && OPEN.indexOf(text[open]) === CLOSE.indexOf(text[i])) {
        match.set(open, i);
      }
    }
  }
  return match;
}

class BreakWidget extends WidgetType {
  constructor(readonly columns: number) {
    super();
  }
  eq(other: BreakWidget) {
    return other.columns === this.columns;
  }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-reflow-break";
    const pad = document.createElement("span");
    pad.style.display = "inline-block";
    pad.style.width = `calc(${this.columns}ch + ${this.columns * INDENT_EXTRA_PX}px)`;
    wrap.append(document.createElement("br"), pad);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

const MAX_REFLOW_LINE = 2000;

function leadingColumns(text: string, tabSize: number): number {
  let columns = 0;
  for (const c of text) {
    if (c === " ") columns++;
    else if (c === "\t") columns += tabSize - (columns % tabSize);
    else break;
  }
  return columns;
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const charWidth = view.defaultCharacterWidth;
  const content = view.contentDOM.clientWidth - 24;
  if (!charWidth || content <= 0) return builder.finish();
  const width = Math.floor(content / charWidth);
  const step = getIndentUnit(view.state);
  const { doc, tabSize } = view.state;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      if (line.length > width && line.length < MAX_REFLOW_LINE) {
        const indentChars = line.text.length - line.text.trimStart().length;
        const body = line.text.slice(indentChars);
        const base = leadingColumns(line.text, tabSize);
        for (const b of reflowBreaks(body, width, step, base)) {
          const widget = new BreakWidget(b.depth * step);
          const start = line.from + indentChars + b.from;
          const end = line.from + indentChars + b.to;
          builder.add(
            start,
            end,
            start === end ? Decoration.widget({ widget, side: 1 }) : Decoration.replace({ widget }),
          );
        }
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export const editorReflow = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    width = 0;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
      this.width = view.contentDOM.clientWidth;
    }
    update(update: ViewUpdate) {
      const width = update.view.contentDOM.clientWidth;
      if (update.docChanged || update.viewportChanged || width !== this.width) {
        this.width = width;
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
