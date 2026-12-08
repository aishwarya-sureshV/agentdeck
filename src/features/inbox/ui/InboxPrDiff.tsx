import { useMemo, useState } from "react";
import type { GithubPrDiff } from "../model/githubTasks";
import { mergePrDiff, parsePrPatch, type PrDiffFile } from "../../source-control/model/prDiff";
import { blocksFromLines, type UnifiedLine } from "../../source-control/model/unifiedDiff";
import { UnifiedDiffView, type UnifiedDiffFileModel } from "../../source-control/ui/UnifiedDiffView";
import {
  HtmlFilePreview,
  isHtmlPath,
  wholeFileFromLines,
} from "../../source-control/ui/HtmlFilePreview";
import { MarkdownModeToggle } from "../../sessions/ui/MarkdownModeToggle";

type Props = {
  diff: GithubPrDiff;
  /** When true, show the whole file (no fold rows). */
  fullFile?: boolean;
  /** File to open and scroll to, such as one picked from the summary. */
  focusPath?: string;
};

export function InboxPrDiff({ diff, fullFile = false, focusPath }: Props) {
  const [previewPath, setPreviewPath] = useState<string>();
  const parsed = useMemo(
    () => mergePrDiff(diff.files, parsePrPatch(diff.patch)),
    [diff],
  );
  // ponytail: an HTML file previews only when its patch holds the whole file
  // (new files, or edits that touch every line); partial hunks would render a
  // broken page. Fetch the head file from GitHub if modified files need it.
  const htmlText = useMemo(() => {
    const texts = new Map<string, string>();
    for (const file of parsed) {
      if (!isHtmlPath(file.path) || file.status === "deleted") continue;
      const text = wholeFileFromLines(file.lines);
      if (text != null) texts.set(file.path, text);
    }
    return texts;
  }, [parsed]);
  const files = useMemo(() => {
    const context = fullFile ? Number.POSITIVE_INFINITY : undefined;
    return parsed.map((file) => ({
      ...toModel(file, diff.truncated, context),
      headerAccessory: htmlText.has(file.path) ? (
        <MarkdownModeToggle
          mode="source"
          onChange={(next) => {
            if (next === "preview") setPreviewPath(file.path);
          }}
        />
      ) : undefined,
    }));
  }, [parsed, diff.truncated, fullFile, htmlText]);

  const previewText = previewPath ? htmlText.get(previewPath) : undefined;
  if (previewPath && previewText != null)
    return (
      <HtmlFilePreview
        className="min-h-[480px] rounded-lg border border-stroke"
        label={previewPath}
        loadHtml={() => Promise.resolve(previewText)}
        onSource={() => setPreviewPath(undefined)}
      />
    );

  return (
    <UnifiedDiffView
      files={files}
      truncated={diff.truncated}
      totals={{ additions: diff.additions, deletions: diff.deletions }}
      fill={false}
      fileLayout="cards"
      initialExpansion="first"
      focusPath={focusPath}
    />
  );
}

function toModel(
  file: PrDiffFile,
  truncated: boolean,
  context?: number,
): UnifiedDiffFileModel {
  const lines = file.lines.map(toUnifiedLine);
  return {
    id: file.path,
    path: file.path,
    label:
      file.status === "renamed" && file.previousPath
        ? `${file.previousPath} → ${file.path}`
        : file.path,
    binary: file.binary,
    emptyMessage:
      !file.binary && file.lines.length === 0
        ? truncated
          ? "Patch unavailable because this change is too large"
          : "No textual diff"
        : undefined,
    additions: file.additions,
    deletions: file.deletions,
    blocks: blocksFromLines(lines, context),
  };
}

function toUnifiedLine(line: PrDiffFile["lines"][number]): UnifiedLine {
  return {
    kind: line.kind,
    text: line.text,
    oldNumber: line.oldNumber,
    newNumber: line.newNumber,
  };
}
