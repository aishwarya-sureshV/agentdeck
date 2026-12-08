import type { WorkspaceTab } from "./layout";

/** Hidden tabs kept mounted besides the active one. Older hidden tabs unmount;
 * their transcripts park in the bounded TranscriptPool, so memory no longer
 * grows with every tab ever opened. */
export const KEEP_MOUNTED_TABS = 5;

/** Most recently active first; the active tab moves to the front. */
export function touchTabRecency(recency: readonly string[], activeId: string): string[] {
  return [activeId, ...recency.filter((id) => id !== activeId)];
}

/** Tabs that must stay mounted: the active one, the most recent hidden ones,
 * and any holding a terminal (unmounting kills its shell) or an unsaved file. */
export function mountedTabIds(
  tabs: readonly WorkspaceTab[],
  activeId: string,
  recency: readonly string[],
  dirtyFileIds: ReadonlySet<string>,
  keep = KEEP_MOUNTED_TABS,
): Set<string> {
  const mounted = new Set<string>([activeId]);
  for (const id of recency) {
    if (mounted.size > keep) break;
    mounted.add(id);
  }
  for (const tab of tabs) {
    const panes = [...tab.editorPanes, ...(tab.terminalPanes ?? [])];
    if (
      (tab.terminalPanes?.length ?? 0) > 0 ||
      panes.some((pane) => pane.files.some((file) => file.terminal || dirtyFileIds.has(file.id)))
    )
      mounted.add(tab.id);
  }
  return mounted;
}
