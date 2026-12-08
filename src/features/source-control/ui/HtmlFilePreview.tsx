import { useEffect, useState } from "react";
import { htmlPreviewUrl } from "../../artifacts/artifacts";
import { HtmlArtifactFrame } from "../../artifacts/ui/HtmlArtifactFrame";
import { MarkdownModeToggle } from "../../sessions/ui/MarkdownModeToggle";

export const isHtmlPath = (path: string) => /\.html?$/i.test(path);

/**
 * One changed HTML file, rendered live as it reads after the change. It runs
 * in the same sandboxed frame as HTML artifacts: scripts run, but it cannot
 * reach the app, fetch, or submit forms.
 */
export function HtmlFilePreview({
  label,
  loadHtml,
  onSource,
  className = "",
}: {
  label: string;
  loadHtml: () => Promise<string>;
  onSource: () => void;
  className?: string;
}) {
  const [src, setSrc] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    loadHtml()
      .then(htmlPreviewUrl)
      .then((url) => live && setSrc(url))
      .catch((err: unknown) => live && setError(String(err)));
    return () => {
      live = false;
    };
    // The loader is rebuilt each render; the file it reads is `label`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label]);

  return (
    <section aria-label={`${label} preview`} className={`flex flex-col ${className}`}>
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-stroke px-3">
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-content/90">
          {label}
        </span>
        <MarkdownModeToggle
          mode="preview"
          onChange={(next) => {
            if (next === "source") onSource();
          }}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
        {error ? (
          <p className="p-4 text-[13px] text-content/50">Couldn’t load preview: {error}</p>
        ) : src ? (
          <HtmlArtifactFrame id={label} title={`${label} preview`} version={0} src={src} />
        ) : (
          <p className="p-4 text-[13px] text-content/40">Loading…</p>
        )}
      </div>
    </section>
  );
}

/**
 * A file's full text after the change, rebuilt from its diff lines, or null
 * when the diff leaves parts of the file out (hunks of a modified file).
 */
export function wholeFileFromLines(
  lines: { kind: string; text: string; newNumber: number | null }[],
): string | null {
  const kept = lines.filter((line) => line.kind === "add" || line.kind === "context");
  if (!kept.length) return null;
  const whole = kept.every((line, index) => line.newNumber === index + 1);
  return whole ? kept.map((line) => line.text).join("\n") : null;
}
