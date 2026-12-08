import { sameProjectPath } from "../../features/projects/model/recents";

// Layout B: projects whose full card is open in the sidebar, in the order
// they were opened. Same key as the earlier sessions-preview cards.
const EXPANDED_PROJECTS_KEY = "agentdeck.expandedProjects";

export function loadExpandedProjects(): string[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(EXPANDED_PROJECTS_KEY) ?? "[]",
    );
    return Array.isArray(saved)
      ? saved.filter((p): p is string => typeof p === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveExpandedProjects(paths: readonly string[]): void {
  try {
    localStorage.setItem(EXPANDED_PROJECTS_KEY, JSON.stringify(paths));
  } catch {
    // Not saved: the cards still open for this window.
  }
}

export function toggleProjectPath(
  paths: readonly string[],
  path: string,
): string[] {
  return paths.some((p) => sameProjectPath(p, path))
    ? paths.filter((p) => !sameProjectPath(p, path))
    : [...paths, path];
}

export function withProjectPath(
  paths: readonly string[],
  path: string,
): readonly string[] {
  return paths.some((p) => sameProjectPath(p, path)) ? paths : [...paths, path];
}

/**
 * The cards stacked in the sidebar: every open project still in the rail, in
 * the order opened, and the current project (folded when it isn't open).
 */
export function projectCardPaths(
  expanded: readonly string[],
  current: string,
  known: readonly string[],
): string[] {
  const cards = expanded.filter(
    (path, index) =>
      known.some((k) => sameProjectPath(k, path)) &&
      expanded.findIndex((p) => sameProjectPath(p, path)) === index,
  );
  return cards.some((p) => sameProjectPath(p, current))
    ? cards
    : [...cards, current];
}

/** The open cards in a new order; projects not shown keep their place after. */
export function reorderedProjectPaths(
  expanded: readonly string[],
  shown: readonly string[],
): string[] {
  return [
    ...shown,
    ...expanded.filter((p) => !shown.some((s) => sameProjectPath(s, p))),
  ];
}

// Heights the user dragged each open card to, by project path.
const CARD_HEIGHTS_KEY = "agentdeck.projectCardHeights";
export const MIN_CARD_HEIGHT = 120;
export const MAX_CARD_HEIGHT = 1200;

export function clampCardHeight(height: number): number {
  return Math.round(
    Math.min(MAX_CARD_HEIGHT, Math.max(MIN_CARD_HEIGHT, height)),
  );
}

export function loadCardHeights(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(CARD_HEIGHTS_KEY) ?? "{}",
    );
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(
      Object.entries(saved).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number",
      ),
    );
  } catch {
    return {};
  }
}

export function saveCardHeights(heights: Record<string, number>): void {
  try {
    localStorage.setItem(CARD_HEIGHTS_KEY, JSON.stringify(heights));
  } catch {
    // Not saved: the heights still hold for this window.
  }
}
