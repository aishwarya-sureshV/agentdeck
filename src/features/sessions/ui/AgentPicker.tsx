import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ChevronDown, FolderPlus, Terminal } from "../../../shared/ui/icons";
import { Popover } from "../../../shared/ui/Popover";
import { projectName } from "../../../shared/lib/paths";
import { homeDir, pickFolders } from "../../../platform/tauri/fs";
import { loadRecents, sameProjectPath } from "../../projects/model/recents";
import { CurrentProjectIcon } from "../../projects/ui/CurrentProjectIcon";
import { HARNESS_TITLE, type HarnessId } from "../model/session";
import { DISCOVERED_AGENTS } from "../data/agentSessions";
import { useInstalledAgents } from "../data/installedAgents";
import { startElsewhere } from "../model/agentStart";
import { HarnessIcon } from "./HarnessIcon";

const TILE =
  "grid size-7 shrink-0 place-items-center rounded-lg bg-content/[0.06] ring-1 ring-inset ring-content/[0.07]";
const TILE_BUTTON =
  "flex w-[88px] flex-col items-center gap-2 rounded-xl px-2 py-3 text-[12px] text-content/80 transition-colors hover:bg-content/[0.06] hover:text-content focus-visible:outline-2 focus-visible:outline-accent";
const TILE_FACE =
  "grid size-10 place-items-center rounded-xl bg-content/[0.06] ring-1 ring-inset ring-content/[0.07]";
const MENU_ITEM =
  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-content/[0.07] focus-visible:bg-content/[0.07]";

/** Arrow keys move between a menu's items. */
function onMenuArrows(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"),
  ];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + step + items.length) % items.length]?.focus();
}

function MenuRow({
  icon,
  title,
  detail,
  autoFocus,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  autoFocus?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      ref={(node) => {
        if (autoFocus && node && !node.dataset.focused) {
          node.dataset.focused = "1";
          node.focus();
        }
      }}
      onClick={onClick}
      className={MENU_ITEM}
    >
      <span className={TILE}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-4">{title}</span>
        <span className="mt-0.5 block truncate text-[10px] leading-4 text-content/40">
          {detail}
        </span>
      </span>
    </button>
  );
}

const agentDetail = (harness: HarnessId) =>
  DISCOVERED_AGENTS.includes(harness) ? "Sessions appear in the sidebar" : "Terminal only";

/**
 * A blank tab's start: the folder as a chip, then one click on an agent.
 * Another folder from the chip moves the start to a new tab there.
 */
export function AgentPicker({
  agents,
  project,
  onPick,
  onPickElsewhere,
  onTerminal,
}: {
  agents: readonly HarnessId[];
  project: string;
  onPick: (harness: HarnessId) => void;
  /** Starts the agent in another folder; without it the chip is fixed. */
  onPickElsewhere?: (cwd: string, harness: HarnessId) => void;
  /** A plain shell in the chosen folder, no agent. */
  onTerminal?: (cwd: string) => void;
}) {
  const chip = useRef<HTMLButtonElement>(null);
  const [folder, setFolder] = useState(project);
  const [open, setOpen] = useState(false);
  const [home, setHome] = useState("");
  useEffect(() => {
    if (open && !home) void homeDir().then(setHome).catch(() => {});
  }, [open, home]);
  const folders = useMemo(() => {
    if (!open) return [];
    const paths = [project, ...loadRecents().map((recent) => recent.path)];
    return paths.filter(
      (path, index) => paths.findIndex((other) => sameProjectPath(other, path)) === index,
    );
  }, [open, project]);
  const here = sameProjectPath(folder, project);
  const name = projectName(folder) || folder;

  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };
  const choose = (path: string) => {
    setFolder(path);
    close();
  };
  const openFolder = async () => {
    setOpen(false);
    const [path] = await pickFolders("Start a session in…");
    if (path) setFolder(path);
    chip.current?.focus();
  };
  const start = (harness: HarnessId) =>
    here || !onPickElsewhere ? onPick(harness) : onPickElsewhere(folder, harness);

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        ref={chip}
        type="button"
        aria-haspopup={onPickElsewhere ? "menu" : undefined}
        aria-expanded={onPickElsewhere ? open : undefined}
        aria-label={`Folder: ${name}`}
        title={folder}
        disabled={!onPickElsewhere}
        onClick={() => setOpen((value) => !value)}
        className={`flex h-7 max-w-72 items-center gap-1.5 rounded-full border border-content/10 pl-2 pr-2.5 text-[12px] text-content transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default ${
          open ? "bg-content/[0.08]" : "bg-content/[0.04] enabled:hover:bg-content/[0.07]"
        }`}
      >
        <CurrentProjectIcon cwd={folder} className="size-4" mascotClassName="size-3" />
        <span className="min-w-0 truncate">{name}</span>
        {onPickElsewhere ? (
          <ChevronDown
            className={`size-3 shrink-0 text-content/40 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            strokeWidth={1.75}
            aria-hidden
          />
        ) : null}
      </button>
      <div role="group" aria-label="Agents" className="flex flex-wrap justify-center gap-1">
        {agents.map((harness) => (
          <button
            key={harness}
            type="button"
            title={agentDetail(harness)}
            onClick={() => start(harness)}
            className={TILE_BUTTON}
          >
            <span className={TILE_FACE}>
              <HarnessIcon harness={harness} className="size-5" />
            </span>
            <span className="max-w-full truncate">{HARNESS_TITLE[harness]}</span>
          </button>
        ))}
        {onTerminal ? (
          <button
            type="button"
            title="A plain shell, no agent"
            onClick={() => onTerminal(folder)}
            className={TILE_BUTTON}
          >
            <span className={TILE_FACE}>
              <Terminal className="size-5 text-content/70" strokeWidth={1.75} aria-hidden />
            </span>
            <span className="max-w-full truncate">Terminal</span>
          </button>
        ) : null}
      </div>
      <span className="text-[10px] leading-4 text-content/35">
        {here ? "One click starts it here" : `Opens a new tab in ${name}`}
      </span>
      {open ? (
        <Popover
          anchor={chip}
          side="bottom"
          align="center"
          gap={6}
          width={300}
          maxHeight={420}
          role="menu"
          aria-label="Folders"
          onDismiss={close}
          onKeyDown={onMenuArrows}
          className="overflow-y-auto p-1.5 text-content"
        >
          {folders.map((path, index) => (
            <MenuRow
              key={path}
              autoFocus={index === 0}
              icon={<CurrentProjectIcon cwd={path} className="size-4" mascotClassName="size-3.5" />}
              title={projectName(path) || path}
              detail={path}
              onClick={() => choose(path)}
            />
          ))}
          <div className="mx-2 my-1.5 border-t border-content/[0.07]" />
          {home ? (
            <MenuRow
              icon={<span className="grid size-4 place-items-center text-[13px] text-content/55">~</span>}
              title="Home folder"
              detail={home}
              onClick={() => choose(home)}
            />
          ) : null}
          <MenuRow
            icon={<FolderPlus className="size-4 text-content/55" strokeWidth={1.75} aria-hidden />}
            title="Open folder…"
            detail="Any folder on this computer"
            onClick={() => void openFolder()}
          />
        </Popover>
      ) : null}
    </div>
  );
}

/**
 * A project's + when the folder is already known: it opens straight to the
 * agents, and picking one starts the session there.
 */
export function AgentMenuButton({
  folder,
  label,
  className,
  onPick,
  children,
}: {
  folder: string;
  label: string;
  className: string;
  onPick: (harness: HarnessId) => void;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const agents = useInstalledAgents(open);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-no-drag
        data-tauri-drag-region="false"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        className={className}
      >
        {children}
      </button>
      {open ? (
        <Popover
          anchor={trigger}
          side="bottom"
          align="start"
          gap={6}
          width={280}
          maxHeight={420}
          role="menu"
          aria-label={`Start in ${projectName(folder) || folder}`}
          onDismiss={close}
          onKeyDown={onMenuArrows}
          className="overflow-y-auto p-1.5 text-content"
        >
          <div className="flex items-center gap-1.5 px-2 pt-1 pb-1.5 text-[10px] leading-4 text-content/45">
            <CurrentProjectIcon cwd={folder} className="size-3.5" mascotClassName="size-2.5" />
            <span className="truncate">Starts in {projectName(folder) || folder}</span>
          </div>
          {agents === null ? null : agents.length === 0 ? (
            <div className="px-2 pb-1.5 text-[11px] leading-4 text-content/50">
              No agents found on your PATH.
            </div>
          ) : (
            agents.map((harness, index) => (
              <MenuRow
                key={harness}
                autoFocus={index === 0}
                icon={<HarnessIcon harness={harness} className="size-4" />}
                title={HARNESS_TITLE[harness]}
                detail={agentDetail(harness)}
                onClick={() => {
                  setOpen(false);
                  onPick(harness);
                }}
              />
            ))
          )}
          {agents === null ? null : (
            <>
              <div className="mx-2 my-1.5 border-t border-content/[0.07]" />
              <MenuRow
                icon={<Terminal className="size-4 text-content/55" strokeWidth={1.75} aria-hidden />}
                title="Terminal"
                detail="A plain shell, no agent"
                onClick={() => {
                  setOpen(false);
                  startElsewhere(null, folder, null);
                }}
              />
            </>
          )}
        </Popover>
      ) : null}
    </>
  );
}
