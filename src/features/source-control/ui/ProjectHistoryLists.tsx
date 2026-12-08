import { capMap } from "../../../shared/lib/capMap";
import { useEffect, useMemo, useState } from "react";
import {
  gitCommitStats,
  type GitCommitStat,
  type GitHistoryCommit,
} from "../../../platform/tauri/fs";
import { formatRelative } from "../../../shared/lib/relativeAge";
import { formatInteger } from "../../../shared/lib/numbers";
import { InboxAvatar } from "../../inbox/ui/InboxComments";
import { inboxStatusMark } from "../../inbox/ui/InboxView";
import {
  githubWorkItemDetails,
  peekGithubWorkItemDetails,
  inboxItemKey,
  inboxItemRef,
  inboxPersonAvatarUrl,
  listInboxItems,
  peekInboxList,
  type InboxItem,
} from "../../inbox/model/githubTasks";
import {
  inboxRailRequest,
  projectPullRequests,
} from "../../inbox/model/inboxRailList";
import { isInboxEntryUnseen, useInboxSeenTick } from "../../inbox/model/inboxSeen";
import type { RecentProject } from "../../projects/model/recents";
import { FileSection, useGitBranchStatus } from "./GitChangesPanel";
import { useGitHistory } from "./GitHistoryGraph";

export const HISTORY_PAGE_SIZE = 20;

let commitsOpen = true;
let pullRequestsOpen = true;
const statsBySha = new Map<string, GitCommitStat>();

export type CommitDayGroup = {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  label: string;
  commits: GitHistoryCommit[];
};

/** Commits in list order, grouped under "<day>" labels such as "Dec 7". */
export function groupCommitsByDay(
  commits: readonly GitHistoryCommit[],
  locale?: string,
): CommitDayGroup[] {
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  });
  const groups: CommitDayGroup[] = [];
  for (const commit of commits) {
    const date = new Date(commit.timestamp * 1000);
    const valid = Number.isFinite(date.getTime()) && commit.timestamp > 0;
    const day = valid
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
      : "";
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.commits.push(commit);
    else
      groups.push({
        day,
        label: valid ? format.format(date) : "Undated",
        commits: [commit],
      });
  }
  return groups;
}

export type CommitsByRemote = {
  /** On the upstream branch, not yet in HEAD (pull brings them in). */
  incoming: GitHistoryCommit[];
  /** In HEAD, not yet on the upstream branch (push sends them). */
  unpushed: GitHistoryCommit[];
  /** In both. Everything in HEAD when there is no upstream to compare. */
  pushed: GitHistoryCommit[];
};

/** Splits loaded history by reachability from HEAD and the upstream tip. */
export function splitCommitsByRemote(
  commits: readonly GitHistoryCommit[],
  upstream: string | null | undefined,
): CommitsByRemote {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const reach = (tip: GitHistoryCommit | undefined) => {
    const seen = new Set<string>();
    const stack = tip ? [tip.sha] : [];
    while (stack.length) {
      const sha = stack.pop()!;
      if (seen.has(sha) || !bySha.has(sha)) continue;
      seen.add(sha);
      stack.push(...bySha.get(sha)!.parents);
    }
    return seen;
  };
  const head = reach(commits.find((c) => c.head));
  const upTip = upstream
    ? commits.find((c) => c.refs.some((r) => r.kind === "remote" && r.name === upstream))
    : undefined;
  if (!upTip) {
    return { incoming: [], unpushed: [], pushed: commits.filter((c) => head.has(c.sha)) };
  }
  const up = reach(upTip);
  const out: CommitsByRemote = { incoming: [], unpushed: [], pushed: [] };
  for (const c of commits) {
    const inHead = head.has(c.sha);
    const inUp = up.has(c.sha);
    if (inHead && inUp) out.pushed.push(c);
    else if (inHead) out.unpushed.push(c);
    else if (inUp) out.incoming.push(c);
  }
  return out;
}

function useCommitStats(cwd: string, shas: string[], enabled: boolean) {
  const key = shas.join(",");
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const missing = shas.filter((sha) => !statsBySha.has(`${cwd}\0${sha}`));
    if (missing.length === 0) return;
    let cancelled = false;
    void gitCommitStats(cwd, missing)
      .then((stats) => {
        for (const stat of stats) statsBySha.set(`${cwd}\0${stat.sha}`, stat);
        capMap(statsBySha, 4000);
        if (!cancelled) setTick((tick) => tick + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // `key` stands for `shas`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd, key, enabled]);
  return (sha: string) => statsBySha.get(`${cwd}\0${sha}`);
}

function ShowMore({ onClick }: { onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="h-7 w-full px-2 text-left text-[12px] text-content/55 hover:bg-content/5 hover:text-content"
      >
        Show more
      </button>
    </li>
  );
}

function SectionNote({ children }: { children: string }) {
  return <li className="px-2 py-1.5 text-[12px] text-content/45">{children}</li>;
}

type CommitKind = "incoming" | "unpushed" | "pushed";

const ARROW_TONE: Record<Exclude<CommitKind, "pushed">, string> = {
  incoming: "bg-sky-300 text-[#16232b]",
  unpushed: "bg-amber-300 text-[#2a2618]",
};

function KindArrow({ kind }: { kind: Exclude<CommitKind, "pushed"> }) {
  return (
    <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {kind === "unpushed" ? (
        <path d="M12 19V5M5 12l7-7 7 7" />
      ) : (
        <path d="M12 5v14M5 12l7 7 7-7" />
      )}
    </svg>
  );
}

function CommitRow({
  commit,
  kind,
  day,
  remoteTag,
  stat,
  now,
  selected,
  onOpenCommit,
}: {
  commit: GitHistoryCommit;
  kind: CommitKind;
  /** Shown on the first commit of each day. */
  day?: string;
  /** The upstream branch name, on the first commit it already has. */
  remoteTag?: string;
  stat: GitCommitStat | undefined;
  now: number;
  selected: boolean;
  onOpenCommit: (commit: GitHistoryCommit, pin?: boolean) => void;
}) {
  const age = formatRelative(commit.timestamp * 1000, now);
  const marked = kind !== "pushed";
  return (
    <li>
      {/* A div, not a button, so the commit id inside can be selected. */}
      <div
        role="button"
        tabIndex={0}
        data-commit-sha={commit.sha}
        title={`${commit.subject}\n${commit.author} · ${commit.shortSha}`}
        aria-current={selected ? "true" : undefined}
        onClick={() => onOpenCommit(commit)}
        onDoubleClick={() => onOpenCommit(commit, true)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onOpenCommit(commit);
        }}
        className={`flex w-full cursor-default items-start gap-2 px-2 py-1.5 text-left outline-none focus-visible:bg-content/5 ${
          selected ? "bg-selection text-content" : "text-content hover:bg-content/5"
        }`}
      >
        <span className="relative shrink-0">
          <InboxAvatar name={commit.author} avatarUrl="" />
          {marked ? (
            <span
              aria-label={kind === "unpushed" ? "Not pushed" : "Incoming"}
              className={`absolute -right-1 -bottom-0.5 grid size-3 place-items-center rounded-full ring-2 ring-background-base ${ARROW_TONE[kind]}`}
            >
              <KindArrow kind={kind} />
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[12px] leading-4">
              {commit.subject || commit.shortSha}
            </span>
            {remoteTag ? (
              <span className="shrink-0 rounded border border-amber-300/20 bg-amber-300/10 px-1 text-[9.5px] font-semibold leading-3.5 text-amber-300/90">
                {remoteTag}
              </span>
            ) : null}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-[10px] leading-3.5 text-content/55">
            <span className="min-w-0 flex-1 truncate">
              {commit.author}
              {day ? (
                <>
                  {" · "}
                  <span className="font-medium text-content/75">{day}</span>
                </>
              ) : null}
              {age ? ` · ${age}` : ""}
            </span>
            {stat && (stat.additions > 0 || stat.deletions > 0) ? (
              <span className="flex shrink-0 items-center gap-1 font-semibold tabular-nums">
                <span className="text-diff-add-fg">+{formatInteger(stat.additions)}</span>
                <span className="text-diff-del-fg">−{formatInteger(stat.deletions)}</span>
              </span>
            ) : null}
            <span
              // Click selects the whole id for copying instead of opening the commit.
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              className={`shrink-0 cursor-text select-all rounded px-1 font-mono ${
                kind === "unpushed"
                  ? "bg-amber-300/10 text-amber-300/90"
                  : kind === "incoming"
                    ? "bg-sky-300/10 text-sky-300/90"
                    : "bg-content/8 text-content/60"
              }`}
            >
              {commit.shortSha}
            </span>
          </span>
        </span>
      </div>
    </li>
  );
}

/** The Changes tab's commits, opened in the main view on click: incoming from
 * the upstream branch, unpushed, then pushed history. One header; the day
 * shows on the first commit of each day, and the upstream branch as a tag. */
export function CommitsSection({
  cwd,
  enabled,
  selectedSha,
  onOpenCommit,
}: {
  cwd: string;
  enabled: boolean;
  selectedSha?: string;
  onOpenCommit: (commit: GitHistoryCommit, pin?: boolean) => void;
}) {
  const [open, setOpen] = useState(commitsOpen);
  const [limit, setLimit] = useState(HISTORY_PAGE_SIZE);
  const { commits, loading, error } = useGitHistory(cwd, enabled && open);
  const upstream = useGitBranchStatus(enabled && open ? cwd : undefined)?.upstream;
  const split = useMemo(() => splitCommitsByRemote(commits, upstream), [commits, upstream]);
  const shownPushed = useMemo(() => split.pushed.slice(0, limit), [split.pushed, limit]);
  const rows = useMemo(
    () => [
      ...split.incoming.map((commit) => ({ commit, kind: "incoming" as const })),
      ...split.unpushed.map((commit) => ({ commit, kind: "unpushed" as const })),
      ...shownPushed.map((commit) => ({ commit, kind: "pushed" as const })),
    ],
    [split.incoming, split.unpushed, shownPushed],
  );
  const statFor = useCommitStats(
    cwd,
    rows.map((row) => row.commit.sha),
    enabled && open,
  );
  // The first commit of each day carries its day label.
  const dayLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const group of groupCommitsByDay(rows.map((row) => row.commit))) {
      const first = group.commits[0];
      if (first) labels.set(first.sha, group.label);
    }
    return labels;
  }, [rows]);
  const now = Date.now();
  const remote = upstream ? upstream : null;
  const firstPushed = remote ? shownPushed[0]?.sha : undefined;
  const ahead = split.unpushed.length;
  const behind = split.incoming.length;
  return (
    <div className="mt-1">
      <FileSection
        title="Commits"
        open={open}
        onToggle={() => {
          commitsOpen = !open;
          setOpen(commitsOpen);
        }}
        trailing={
          ahead || behind ? (
            <span className="flex shrink-0 items-center gap-2 pr-1 text-[10.5px] font-semibold">
              {behind ? (
                <span className="flex items-center gap-0.5 text-sky-300/90" title={remote ? `On ${remote}, not pulled yet` : undefined}>
                  <KindArrow kind="incoming" />
                  {behind} to pull
                </span>
              ) : null}
              {ahead ? (
                <span className="flex items-center gap-0.5 text-amber-300/90" title={remote ? `Not on ${remote} yet` : undefined}>
                  <KindArrow kind="unpushed" />
                  {ahead} to push
                </span>
              ) : null}
            </span>
          ) : null
        }
        headerActions={[]}
      >
        {error ? (
          <SectionNote>{`Couldn’t load commits: ${error}`}</SectionNote>
        ) : commits.length === 0 ? (
          <SectionNote>{loading ? "Loading commits…" : "No commits yet"}</SectionNote>
        ) : null}
        {rows.map(({ commit, kind }) => (
          <CommitRow
            key={commit.sha}
            commit={commit}
            kind={kind}
            day={dayLabels.get(commit.sha)}
            remoteTag={commit.sha === firstPushed ? remote ?? undefined : undefined}
            stat={statFor(commit.sha)}
            now={now}
            selected={commit.sha === selectedSha}
            onOpenCommit={onOpenCommit}
          />
        ))}
        {split.pushed.length > limit ? (
          <ShowMore onClick={() => setLimit((value) => value + HISTORY_PAGE_SIZE)} />
        ) : null}
      </FileSection>
    </div>
  );
}

function useProjectPullRequests(
  recents: RecentProject[],
  cwd: string,
  enabled: boolean,
): { items: InboxItem[]; loading: boolean } {
  const request = useMemo(() => inboxRailRequest(recents, cwd), [recents, cwd]);
  const [all, setAll] = useState<InboxItem[] | null>(
    () => peekInboxList(request.projects, request.query)?.items ?? null,
  );
  useEffect(() => {
    if (!enabled) return;
    setAll(peekInboxList(request.projects, request.query)?.items ?? null);
    let cancelled = false;
    void listInboxItems(request.projects, request.query)
      .then((result) => {
        if (!cancelled) setAll(result.items);
      })
      .catch(() => {
        if (!cancelled) setAll((current) => current ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, request]);
  const items = useMemo(() => projectPullRequests(all ?? [], cwd), [all, cwd]);
  return { items, loading: all == null };
}

/** Author and branches, from the Inbox's detail cache (GitHub only). */
function usePullRequestDetails(items: InboxItem[], enabled: boolean) {
  const [, setTick] = useState(0);
  const key = items.map(inboxItemKey).join(",");
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    for (const item of items) {
      if (item.provider !== "github" || !item.projectPath) continue;
      if (peekGithubWorkItemDetails(item.repo, "pr", item.number)) continue;
      void githubWorkItemDetails(item.projectPath, item.repo, "pr", item.number)
        .then(() => {
          if (!cancelled) setTick((tick) => tick + 1);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // `key` stands for `items`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return (item: InboxItem) =>
    item.provider === "github"
      ? peekGithubWorkItemDetails(item.repo, "pr", item.number)
      : null;
}

/** The project's open pull requests from the Inbox, opened in the main view. */
export function PullRequestsSection({
  cwd,
  recents,
  enabled,
  selectedKey,
  onOpenPullRequest,
}: {
  cwd: string;
  recents: RecentProject[];
  enabled: boolean;
  selectedKey?: string | null;
  onOpenPullRequest: (item: InboxItem) => void;
}) {
  const [open, setOpen] = useState(pullRequestsOpen);
  const [limit, setLimit] = useState(HISTORY_PAGE_SIZE);
  const { items, loading } = useProjectPullRequests(recents, cwd, enabled);
  useInboxSeenTick();
  const shown = items.slice(0, limit);
  const detailsFor = usePullRequestDetails(shown, enabled && open);
  const now = Date.now();
  return (
    <div className="mt-2 border-t border-stroke pt-1">
      <FileSection
        title="Pull requests"
        count={items.length > 0 ? items.length : undefined}
        open={open}
        onToggle={() => {
          pullRequestsOpen = !open;
          setOpen(pullRequestsOpen);
        }}
        headerActions={[]}
      >
        {items.length === 0 ? (
          <SectionNote>
            {loading ? "Loading pull requests…" : "No open pull requests"}
          </SectionNote>
        ) : null}
        {shown.map((item) => {
          const key = inboxItemKey(item);
          const details = detailsFor(item);
          const author = details?.author ?? "";
          const status = inboxStatusMark(item);
          const age = formatRelative(Date.parse(item.updatedAt), now);
          const unseen = isInboxEntryUnseen({
            key,
            updatedAt: item.updatedAt,
          });
          const selected = key === selectedKey;
          return (
            <li key={key}>
              <button
                type="button"
                title={item.title}
                aria-current={selected ? "true" : undefined}
                onClick={() => onOpenPullRequest(item)}
                className={`flex w-full items-start gap-2 px-2 py-1.5 text-left ${
                  selected
                    ? "bg-selection text-content"
                    : "text-content hover:bg-content/5"
                }`}
              >
                <InboxAvatar
                  name={author || item.repo || "?"}
                  avatarUrl={
                    author
                      ? inboxPersonAvatarUrl(
                          item.provider,
                          author,
                          details?.authorAvatarUrl,
                        )
                      : ""
                  }
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[12px] leading-4">
                      {item.title}
                    </span>
                    {unseen ? (
                      <span
                        aria-label="Unread"
                        className="size-2 shrink-0 rounded-full bg-accent"
                      />
                    ) : null}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[10px] leading-3.5 text-content/55">
                    <status.Icon
                      aria-label={status.label}
                      className={`size-3 shrink-0 ${status.className}`}
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {[inboxItemRef(item), author, age]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {details?.headRefName && details.baseRefName ? (
                    <span className="truncate font-mono text-[10px] leading-3.5 text-content/45">
                      {details.headRefName} → {details.baseRefName}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
        {items.length > limit ? (
          <ShowMore onClick={() => setLimit((value) => value + HISTORY_PAGE_SIZE)} />
        ) : null}
      </FileSection>
    </div>
  );
}
