import { useRef, useState } from "react";
import { ChevronDown } from "../../shared/ui/icons";
import { Popover } from "../../shared/ui/Popover";
import { projectKey, projectName } from "../../shared/lib/paths";
import { sameProjectPath } from "../../features/projects/model/recents";
import { CurrentProjectIcon } from "../../features/projects/ui/CurrentProjectIcon";
import { useProjectAppearance } from "../../features/projects/hooks/useProjectAppearance";
import { resolveTabGroupColor } from "../../features/workspace/model/tabGroups";

export type ProjectTabCount = { path: string; count: number };

/**
 * "project ▾ /" ahead of the tabs: names whose tabs these are, and switches
 * to another project with open tabs.
 */
export function ProjectCrumb({
  cwd,
  projects,
  onSelect,
}: {
  cwd: string;
  projects: readonly ProjectTabCount[];
  onSelect: (path: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const name = projectName(cwd) || cwd;
  const { groupColors, groupCustomColors } = useProjectAppearance();
  const color = resolveTabGroupColor(projectKey(cwd), groupColors, groupCustomColors, projectName(cwd));
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div className="flex shrink-0 items-center self-center pr-1.5 pl-1" data-tauri-drag-region="false">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Project: ${name}`}
        title={cwd}
        onClick={() => setOpen((value) => !value)}
        // The project's own colour, tinted, so it reads as the project and not a tab.
        style={{ background: `color-mix(in srgb, ${color} 14%, transparent)` }}
        className="flex h-6.5 max-w-48 items-center gap-1.5 rounded-md pr-1.5 pl-1 text-content hover:brightness-125 aria-expanded:brightness-125"
      >
        <CurrentProjectIcon cwd={cwd} className="size-4.5" mascotClassName="size-3" />
        <span className="min-w-0 truncate text-[13px] font-semibold">{name}</span>
        <ChevronDown className="size-3 shrink-0 text-content/45" strokeWidth={1.75} aria-hidden />
      </button>
      {open ? (
        <Popover
          anchor={trigger}
          side="bottom"
          align="start"
          gap={6}
          width={300}
          maxHeight={420}
          role="menu"
          aria-label="Projects with open tabs"
          onDismiss={close}
          className="overflow-y-auto p-1.5 text-content"
        >
          <div className="px-2 pt-1.5 pb-1 text-[10px] font-semibold tracking-[0.08em] text-content/40 uppercase">
            Projects with open tabs
          </div>
          {projects.map(({ path, count }) => {
            const current = sameProjectPath(path, cwd);
            return (
              <button
                key={path}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  if (!current) onSelect(path);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-content/[0.07] focus-visible:bg-content/[0.07] ${
                  current ? "bg-content/[0.07]" : ""
                }`}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-content/[0.06] ring-1 ring-inset ring-content/[0.07]">
                  <CurrentProjectIcon cwd={path} className="size-4" mascotClassName="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-4">
                    {projectName(path) || path}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] leading-4 text-content/40">
                    {path}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-content/45">
                  {count} {count === 1 ? "tab" : "tabs"}
                </span>
                {current ? <span className="shrink-0 text-[11px] text-content/60">✓</span> : null}
              </button>
            );
          })}
        </Popover>
      ) : null}
    </div>
  );
}
