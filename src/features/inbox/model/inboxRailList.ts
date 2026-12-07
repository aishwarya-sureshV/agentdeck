import type { RecentProject } from "../../projects/model/recents";
import { inProjectScope } from "../../projects/model/projectScope";
import {
  inboxProjectsForRail,
  type InboxItem,
  type InboxQuery,
} from "./githubTasks";
import {
  inboxFetchState,
  loadInboxFilters,
  pruneInboxFilters,
} from "./inboxFilters";
import { loadHiddenJiraProjectIds } from "./jira";
import { loadHiddenLinearTeamIds } from "./linear";

/** The projects and query the Inbox fetches with, so callers share its cache. */
export function inboxRailRequest(
  recents: RecentProject[],
  cwd: string,
): { projects: RecentProject[]; query: InboxQuery } {
  const projects = inboxProjectsForRail(recents, cwd);
  const filters = pruneInboxFilters(
    loadInboxFilters(),
    projects.map((project) => project.path),
  );
  return {
    projects,
    query: {
      assignedToMe: filters.assignedToMe,
      state: inboxFetchState(filters),
      search: "",
      linearHiddenTeamIds: loadHiddenLinearTeamIds(),
      jiraHiddenProjectIds: loadHiddenJiraProjectIds(),
    },
  };
}

/**
 * A project's open pull requests, matched the way a project-scoped Inbox
 * matches items, newest activity first.
 */
export function projectPullRequests(
  items: readonly InboxItem[],
  project: string,
): InboxItem[] {
  if (!project || project === "~") return [];
  return items
    .filter(
      (item) =>
        item.kind === "pr" &&
        !/^(closed|merged|declined|superseded)$/i.test(item.state) &&
        inProjectScope(item.projectPath, project),
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
