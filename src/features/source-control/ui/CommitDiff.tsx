import { capMap } from "../../../shared/lib/capMap";
import { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  ChevronRight,
  Copy,
  ExternalLink,
  GitBranch,
  Loader,
  Undo2,
  X,
} from "../../../shared/ui/icons";
import {
  gitCommitFileBlob,
  gitCommitFileDiff,
  gitCommitFiles,
  gitCommitMessage,
  gitRemoteUrls,
  gitRevertCommit,
  notifyGitChanged,
  type GitChangedFile,
} from "../../../platform/tauri/fs";
import { copyText } from "../../../platform/tauri/clipboard";
import { projectName } from "../../../shared/lib/paths";
import { formatInteger } from "../../../shared/lib/numbers";
import { blocksFromLines } from "../model/unifiedDiff";
import {
  CODE_HOST_LABELS,
  codeHostFromRemote,
  commitWebUrl,
} from "../model/codeHost";
import type { CommitTabSource } from "../../workspace/model/layout";
import { formatRelativeTime } from "../../inbox/model/githubTasks";
import { InboxAvatar } from "../../inbox/ui/InboxComments";
import {
  ACTION_GHOST,
  InboxDetailTab,
} from "../../inbox/ui/InboxView";
import {
  ChangeList,
  FileSection,
  cachedIndex,
  confirmNative,
} from "./GitChangesPanel";
import { forEachConcurrent } from "../../../shared/lib/concurrent";
import type { UnifiedFileDiff } from "../model/unifiedDiff";
import { prepareUnifiedDiff } from "../model/diffWorker";
import { UnifiedDiffView, type UnifiedDiffFileModel } from "./UnifiedDiffView";
import { HtmlFilePreview, isHtmlPath } from "./HtmlFilePreview";
import type { DiffMedia } from "../model/unifiedDiffDocument";
import { MarkdownDocumentPreview } from "../../sessions/ui/MarkdownDocumentPreview";
import { MarkdownModeToggle } from "../../sessions/ui/MarkdownModeToggle";
import { isImagePath, sniffImageMime } from "../../files/model/filePreview";

type Props = {
  cwd: string;
  sha: string;
  visible?: boolean;
  /** With it, the view gets the Inbox-style header, tabs and file tree. */
  commit?: CommitTabSource;
  /** The project a worktree belongs to, which names it in the header. */
  projectCwd?: string;
  onClose?: () => void;
};

type CommitTab = "summary" | "code";
type DiffMode = "hunks" | "full";
const NO_ACTION = () => {};
let commitTreeView: "tree" | "list" = "tree";

type LoadedDiff = {
  binary: boolean;
  tooLarge: boolean;
  media?: DiffMedia;
  unified: UnifiedFileDiff | null;
  error?: string;
};

const DIFF_LOAD_CONCURRENCY = 4;

// Commits are immutable, so a reopened commit reuses its image URLs. The
// newest 60 stay; older ones are revoked so their bytes are freed.
const imageUrls = new Map<string, string | undefined>();
const IMAGE_URL_CAP = 60;

async function imageUrl(
  cwd: string,
  sha: string,
  relative: string,
  before: boolean,
): Promise<string | undefined> {
  const key = `${cwd}\0${sha}\0${relative}\0${before}`;
  if (imageUrls.has(key)) return imageUrls.get(key);
  const bytes = await gitCommitFileBlob(cwd, sha, relative, before).catch(
    () => new Uint8Array(),
  );
  // Sniffed, not trusted from the name: only real raster images are shown.
  const mime = bytes.length ? sniffImageMime(bytes) : null;
  const url = mime
    ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
    : undefined;
  imageUrls.set(key, url);
  capMap(imageUrls, IMAGE_URL_CAP, (old) => {
    if (old) URL.revokeObjectURL(old);
  });
  return url;
}

async function loadImagePair(
  cwd: string,
  sha: string,
  relative: string,
  status: string,
): Promise<DiffMedia> {
  const [before, after] = await Promise.all([
    status === "added" ? undefined : imageUrl(cwd, sha, relative, true),
    status === "deleted" ? undefined : imageUrl(cwd, sha, relative, false),
  ]);
  return { before, after };
}

export function CommitDiff({
  cwd,
  sha,
  visible = true,
  commit,
  projectCwd,
  onClose,
}: Props) {
  const [tab, setTab] = useState<CommitTab>("summary");
  const [diffMode, setDiffMode] = useState<DiffMode>("hunks");
  // A Markdown file shown rendered in place of the diffs, as GitHub's
  // per-file rich diff does.
  const [previewId, setPreviewId] = useState<string>();
  const [focus, setFocus] = useState<string | undefined>();
  const [treeView, setTreeView] = useState(commitTreeView);
  const [files, setFiles] = useState<GitChangedFile[] | null>(null);
  const [diffs, setDiffs] = useState<Map<string, LoadedDiff>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const loadedScope = useRef("");
  // Commit hashes are immutable. Tab visibility must not refetch or reparse
  // an already-complete review; interrupted loads can resume cached files.
  const completedScope = useRef("");
  const diffsRef = useRef(diffs);
  diffsRef.current = diffs;

  useEffect(() => {
    if (!visible) return;
    if (!cwd || cwd === "~" || !sha) {
      setFiles([]);
      setDiffs(new Map());
      return;
    }

    let disposed = false;
    let generation = 0;
    const controller = new AbortController();
    const scope = `${cwd}\0${sha}`;
    const sameScope = loadedScope.current === scope;
    if (!sameScope) {
      completedScope.current = "";
      loadedScope.current = scope;
      setFiles(null);
      setDiffs(new Map());
    }
    if (completedScope.current === scope) return;

    const run = () => {
      const current = ++generation;
      let failed = false;
      void gitCommitFiles(cwd, sha)
        .then(async (listed) => {
          if (disposed || current !== generation) return;
          setFiles(listed);
          const retained = new Set(listed.map((file) => file.relative));
          setDiffs(
            (existing) =>
              new Map([...existing].filter(([id]) => retained.has(id))),
          );
          setError(null);
          await forEachConcurrent(
            listed,
            DIFF_LOAD_CONCURRENCY,
            async (file, index) => {
              const cached = sameScope
                ? diffsRef.current.get(file.relative)
                : undefined;
              if (cached && !cached.error) return;
              let loaded: LoadedDiff;
              try {
                const diff = await gitCommitFileDiff(cwd, sha, file.relative);
                const unified =
                  !diff.binary && !diff.tooLarge
                    ? await prepareUnifiedDiff(
                        diff.original,
                        diff.current,
                        controller.signal,
                        index === 0 ? 0 : 1,
                      )
                    : null;
                loaded = {
                  binary: diff.binary,
                  tooLarge: diff.tooLarge,
                  unified,
                  media:
                    diff.binary && isImagePath(file.relative)
                      ? await loadImagePair(cwd, sha, file.relative, diff.status)
                      : undefined,
                };
              } catch (caught: unknown) {
                failed = true;
                loaded = {
                  binary: false,
                  tooLarge: false,
                  unified: null,
                  error:
                    caught instanceof Error ? caught.message : String(caught),
                };
              }
              if (disposed || current !== generation) return;
              setDiffs((existing) => {
                const next = new Map(existing);
                next.set(file.relative, loaded);
                return next;
              });
            },
            () => !disposed && current === generation,
          );
          if (!disposed && current === generation && !failed)
            completedScope.current = scope;
        })
        .catch((caught: unknown) => {
          if (disposed || current !== generation) return;
          setError(caught instanceof Error ? caught.message : String(caught));
          setFiles([]);
        });
    };

    run();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [cwd, sha, visible]);

  const models = useMemo<UnifiedDiffFileModel[]>(() => {
    if (!files) return [];
    return files.map((file) => {
      const loaded = diffs.get(file.relative);
      const unified = loaded?.unified ?? null;
      return {
        id: file.relative,
        path: file.path,
        label: file.relative,
        binary: loaded?.binary,
        tooLarge: loaded?.tooLarge,
        media: loaded?.media,
        headerAccessory:
          unified &&
          (isMarkdownPath(file.relative) || isHtmlPath(file.relative)) &&
          file.status !== "deleted" ? (
            <MarkdownModeToggle
              mode="source"
              onChange={(next) => {
                if (next === "preview") setPreviewId(file.relative);
              }}
            />
          ) : undefined,
        emptyMessage:
          loaded == null
            ? "Loading…"
            : loaded.error
              ? `Couldn’t load diff: ${loaded.error}`
              : unified != null &&
                  unified.additions === 0 &&
                  unified.deletions === 0 &&
                  !loaded.binary
                ? "No textual diff"
                : undefined,
        additions: unified?.additions ?? file.additions,
        deletions: unified?.deletions ?? file.deletions,
        blocks:
          unified && diffMode === "full"
            ? blocksFromLines(unified.lines, Number.POSITIVE_INFINITY)
            : (unified?.blocks ?? []),
      };
    });
  }, [diffs, diffMode, files]);

  const totals = useMemo(() => {
    return models.reduce(
      (sum, file) => ({
        additions: sum.additions + file.additions,
        deletions: sum.deletions + file.deletions,
      }),
      { additions: 0, deletions: 0 },
    );
  }, [models]);

  if (!cwd || cwd === "~") {
    return (
      <p className="grid h-full place-items-center text-[13px] text-content/45">
        No project folder
      </p>
    );
  }
  if (error) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <AlertCircle className="mx-auto mb-3 size-5 text-red-400" />
        <p className="text-[13px] text-content">Couldn’t load commit</p>
        <p className="mt-1 text-[12px] text-content/50">{error}</p>
      </div>
    );
  }
  if (files == null) {
    return (
      <div className="grid h-full place-items-center text-content/40">
        <Loader className="size-4 animate-spin" strokeWidth={1.75} />
      </div>
    );
  }

  if (!commit)
    return <UnifiedDiffView files={models} totals={totals} visible={visible} />;

  // Markdown files as they read after the commit, for "Preview".
  const markdown = files.flatMap((file) => {
    const unified = diffs.get(file.relative)?.unified;
    if (!isMarkdownPath(file.relative) || !unified) return [];
    const lines = unified.lines.filter(
      (line) => line.kind === "add" || line.kind === "context",
    );
    if (!lines.length) return [];
    return [
      {
        id: file.relative,
        path: file.path,
        text: lines.map((line) => line.text).join("\n"),
      },
    ];
  });
  const previewing = markdown.find((file) => file.id === previewId);
  // HTML files render from the whole file at the commit, not the diff lines.
  const htmlPreviewing = files.find(
    (file) => file.relative === previewId && isHtmlPath(file.relative),
  );

  // Rows take each file's counted lines once its diff has loaded.
  const treeFiles = files.map((file) => {
    const model = models.find((entry) => entry.id === file.relative);
    return model
      ? { ...file, additions: model.additions, deletions: model.deletions }
      : file;
  });
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col text-content">
      <CommitHeader
        cwd={cwd}
        project={projectName(projectCwd ?? cwd)}
        commit={commit}
        fileCount={files.length}
        totals={totals}
        tab={tab}
        onTab={setTab}
        diffMode={diffMode}
        onDiffMode={setDiffMode}
        onClose={onClose}
      />
      {tab === "summary" ? (
        <CommitSummary cwd={cwd} sha={sha} visible={visible} />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1">
          <div className="w-60 shrink-0 overflow-y-auto overscroll-none border-r border-stroke py-1">
            <FileSection
              title="Files"
              count={files.length}
              open
              onToggle={NO_ACTION}
              view={treeView}
              onToggleView={() => {
                commitTreeView = treeView === "tree" ? "list" : "tree";
                setTreeView(commitTreeView);
              }}
              headerActions={[]}
            >
              <ChangeList
                files={treeFiles}
                view={treeView}
                kind="unstaged"
                selected={focus}
                busy={null}
                readOnly
                onOpenFile={(path) => {
                  const file = files.find((entry) => entry.path === path);
                  if (!file) return;
                  // A second click on the same row scrolls to it again.
                  setPreviewId(undefined);
                  setFocus(undefined);
                  requestAnimationFrame(() => setFocus(file.relative));
                }}
                onAction={NO_ACTION}
                onFolderAction={NO_ACTION}
              />
            </FileSection>
          </div>
          <div className="relative min-h-0 min-w-0 flex-1">
            {htmlPreviewing ? (
              <HtmlFilePreview
                className="absolute inset-0"
                label={htmlPreviewing.relative}
                loadHtml={() =>
                  gitCommitFileBlob(cwd, sha, htmlPreviewing.relative, false).then(
                    (bytes) => new TextDecoder().decode(bytes),
                  )
                }
                onSource={() => setPreviewId(undefined)}
              />
            ) : previewing ? (
              <MarkdownFilePreview
                cwd={cwd}
                file={previewing}
                onSource={() => setPreviewId(undefined)}
              />
            ) : (
            <UnifiedDiffView
              files={models}
              totals={totals}
              visible={visible}
              fileLayout="cards"
              initialExpansion="first"
              focusId={focus}
            />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function useOriginRemote(cwd: string) {
  const [remote, setRemote] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void gitRemoteUrls(cwd)
      .then((urls) => {
        if (!cancelled) setRemote(urls[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cwd]);
  return remote;
}

/** The Inbox detail header, for a commit. */
function CommitHeader({
  cwd,
  project,
  commit,
  fileCount,
  totals,
  tab,
  onTab,
  diffMode,
  onDiffMode,
  onClose,
}: {
  cwd: string;
  project: string;
  commit: CommitTabSource;
  fileCount: number;
  totals: { additions: number; deletions: number };
  tab: CommitTab;
  onTab: (tab: CommitTab) => void;
  diffMode: DiffMode;
  onDiffMode: (mode: DiffMode) => void;
  onClose?: () => void;
}) {
  const remote = useOriginRemote(cwd);
  const host = remote ? codeHostFromRemote(remote) : null;
  const webUrl = remote ? commitWebUrl(remote, commit.sha) : null;
  const branch = cachedIndex(cwd)?.branch;
  const [copied, setCopied] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const committed =
    commit.timestamp != null
      ? formatRelativeTime(new Date(commit.timestamp * 1000).toISOString())
      : "";
  const parent = commit.parents?.[0];
  const revert = async () => {
    if (reverting) return;
    const ok = await confirmNative(
      `Revert ${commit.shortSha}? This adds a commit on ${branch ?? "the current branch"} that undoes it.`,
      "Revert",
    );
    if (!ok) return;
    setReverting(true);
    setActionError(null);
    try {
      await gitRevertCommit(cwd, commit.sha);
      notifyGitChanged();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setReverting(false);
    }
  };
  return (
    <div data-commit-detail-header className="relative shrink-0 border-b border-stroke">
      {/* Summary is a centred page; Code spans the window, so the header
          lines up with the file list and diff below it. */}
      <div
        className={`flex w-full flex-col gap-2.5 pt-5 ${
          tab === "code" ? "px-4" : "mx-auto max-w-5xl px-8"
        }`}
      >
        <header className="flex flex-col gap-2.5">
          <div className="flex min-w-0 items-center gap-2 text-[12px] text-content/50">
            <GitBranch className="size-3.5 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 truncate">{project}</span>
            {branch ? (
              <>
                <ChevronRight aria-hidden className="size-3 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 truncate">{branch}</span>
              </>
            ) : null}
            <ChevronRight aria-hidden className="size-3 shrink-0" strokeWidth={1.75} />
            <span className="shrink-0 font-mono">{commit.shortSha}</span>
            {onClose ? (
              <button
                type="button"
                aria-label="Close commit"
                title="Close commit"
                onClick={onClose}
                className="ml-auto grid size-6 shrink-0 place-items-center rounded-md text-content/50 hover:bg-content/10 hover:text-content"
              >
                <X className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>
          <h1
            title={commit.subject}
            className="line-clamp-2 text-[20px] font-semibold leading-tight text-content"
          >
            {commit.subject || commit.shortSha}
          </h1>
          <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[12px] text-content/50">
            {commit.author ? (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <InboxAvatar name={commit.author} avatarUrl="" />
                <span className="min-w-0 truncate">
                  {commit.author}
                  {committed ? ` committed ${committed}` : ""}
                </span>
              </span>
            ) : null}
            {parent ? (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0">
                  parent <span className="font-mono">{parent.slice(0, 7)}</span>
                </span>
              </>
            ) : null}
            <span aria-hidden>·</span>
            <span className="shrink-0">
              {fileCount} {fileCount === 1 ? "file" : "files"}
            </span>
            {totals.additions > 0 || totals.deletions > 0 ? (
              <span className="flex shrink-0 items-center gap-1 font-semibold tabular-nums">
                <span className="text-diff-add-fg">+{formatInteger(totals.additions)}</span>
                <span className="text-diff-del-fg">−{formatInteger(totals.deletions)}</span>
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={reverting}
              onClick={() => void revert()}
              className={`${ACTION_GHOST} disabled:opacity-40`}
            >
              {reverting ? (
                <Loader className="size-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Undo2 className="size-3.5" strokeWidth={1.75} />
              )}
              Revert
            </button>
            <button
              type="button"
              onClick={() => {
                void copyText(commit.sha).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
              className={ACTION_GHOST}
            >
              <Copy className="size-3.5" strokeWidth={1.75} />
              {copied ? "Copied" : "Copy hash"}
            </button>
            {webUrl && host ? (
              <button
                type="button"
                onClick={() => void openUrl(webUrl)}
                className={ACTION_GHOST}
              >
                <ExternalLink className="size-3.5" strokeWidth={1.75} />
                Open in {CODE_HOST_LABELS[host]}
              </button>
            ) : null}
          </div>
          {actionError ? (
            <p className="text-[12px] text-red-400/90">{actionError}</p>
          ) : null}
        </header>
        <div className="flex h-9 items-stretch gap-4">
          <div role="tablist" aria-label="Commit sections" className="flex items-stretch gap-4">
            <InboxDetailTab
              label="Summary"
              selected={tab === "summary"}
              onSelect={() => onTab("summary")}
            />
            <InboxDetailTab
              label="Code"
              count={fileCount}
              selected={tab === "code"}
              onSelect={() => onTab("code")}
            />
          </div>
          {tab === "code" ? (
            <div
              role="group"
              aria-label="Diff context"
              className="ml-auto flex items-center self-center rounded-md border border-content/10 bg-content/[0.03] p-0.5"
            >
              {(["hunks", "full"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={diffMode === mode}
                  onClick={() => onDiffMode(mode)}
                  className={`rounded px-2.5 py-1 text-[11px] leading-none ${
                    diffMode === mode
                      ? "bg-selection text-content"
                      : "text-content/45 hover:text-content/70"
                  }`}
                >
                  {mode === "hunks" ? "Hunks" : "Full file"}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function CommitSummary({
  cwd,
  sha,
  visible,
}: {
  cwd: string;
  sha: string;
  visible: boolean;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void gitCommitMessage(cwd, sha)
      .then((text) => {
        if (!cancelled) setMessage(text);
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, sha, visible]);
  // The subject is the title; the summary is the rest of the message.
  const body = message?.split(/\r?\n/).slice(1).join("\n").trim();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-none">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-8 py-5">
        {error ? (
          <p className="text-[13px] text-content/50">{error}</p>
        ) : message == null ? (
          <Loader className="size-4 animate-spin text-content/40" strokeWidth={1.75} />
        ) : body ? (
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-content/85">
            {body}
          </p>
        ) : (
          <p className="text-[13px] text-content/45">No description</p>
        )}
      </div>
    </div>
  );
}

const isMarkdownPath = (path: string) => /\.(md|mdx|markdown)$/i.test(path);

/** One changed Markdown file, rendered as it reads after the commit. */
function MarkdownFilePreview({
  cwd,
  file,
  onSource,
}: {
  cwd: string;
  file: { id: string; path: string; text: string };
  onSource: () => void;
}) {
  return (
    <section
      aria-label={`${file.id} preview`}
      className="absolute inset-0 flex flex-col"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-stroke px-3">
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-content/90">
          {file.id}
        </span>
        <MarkdownModeToggle
          mode="preview"
          onChange={(next) => {
            if (next === "source") onSource();
          }}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-none px-8 py-5">
        <MarkdownDocumentPreview
          text={file.text}
          metadataLabel="Properties"
          cwd={cwd}
          documentPath={file.path}
        />
      </div>
    </section>
  );
}
