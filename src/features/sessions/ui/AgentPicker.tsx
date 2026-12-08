import { useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, Terminal } from "../../../shared/ui/icons";
import { Popover } from "../../../shared/ui/Popover";
import { HARNESS_TITLE, type HarnessId } from "../model/session";
import { DISCOVERED_AGENTS } from "../data/agentSessions";
import { HarnessIcon } from "./HarnessIcon";

const TILE =
  "grid size-7 shrink-0 place-items-center rounded-lg bg-content/[0.06] ring-1 ring-inset ring-content/[0.07]";

/** New-session agent chooser, in the usage popover's visual language. */
export function AgentPicker({
  agents,
  project,
  onPick,
}: {
  agents: readonly HarnessId[];
  project: string;
  onPick: (harness: HarnessId) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [open, setOpen] = useState(false);
  const folder = project.split("/").filter(Boolean).pop() ?? project;

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const onMenuKey = (event: KeyboardEvent) => {
    const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (at + step + agents.length) % agents.length;
    items.current[next]?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`group flex w-80 items-center gap-2.5 rounded-xl border border-content/10 px-3 py-2.5 text-left shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
          open ? "bg-content/[0.08]" : "bg-content/[0.04] hover:bg-content/[0.07]"
        }`}
      >
        <span className={TILE}>
          <Terminal className="size-4 text-content/55" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-4 text-content">
            Choose an agent
          </span>
          <span className="mt-0.5 block truncate text-[10px] leading-4 text-content/40">
            Starts in {folder}
          </span>
        </span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-content/40 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      {open ? (
        <Popover
          anchor={trigger}
          side="bottom"
          align="center"
          gap={6}
          width={320}
          maxHeight={420}
          role="menu"
          aria-label="Agents"
          onDismiss={close}
          onKeyDown={onMenuKey}
          className="overflow-y-auto p-1.5 text-content"
        >
          {agents.map((harness, index) => (
            <button
              key={harness}
              ref={(node) => {
                items.current[index] = node;
                if (index === 0 && node && !node.dataset.focused) {
                  node.dataset.focused = "1";
                  node.focus();
                }
              }}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(harness);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-content/[0.07] focus-visible:bg-content/[0.07]"
            >
              <span className={TILE}>
                <HarnessIcon harness={harness} className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium leading-4">
                  {HARNESS_TITLE[harness]}
                </span>
                <span className="mt-0.5 block text-[10px] leading-4 text-content/40">
                  {DISCOVERED_AGENTS.includes(harness)
                    ? "Sessions appear in the sidebar"
                    : "Terminal only"}
                </span>
              </span>
            </button>
          ))}
          <div className="mx-2 mt-1.5 border-t border-content/[0.07] pt-2 pb-1 text-[10px] leading-4 text-content/35">
            Commands live in ~/.config/agentdeck/agents.json
          </div>
        </Popover>
      ) : null}
    </>
  );
}
