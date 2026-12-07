import { useEffect, useState } from "react";
import { Modal } from "../../../shared/ui/Modal";
import { SecondaryButton } from "../../../shared/ui/SecondaryButton";
import { Folder } from "../../../shared/ui/icons";
import { prettyCwd } from "../../../shared/lib/paths";
import { gitRemoteUrls } from "../../../platform/tauri/fs";
import { codeHostFromRemotes } from "../../source-control/model/codeHost";
import { InboxProviderMark } from "../../inbox/ui/InboxProviderMark";
import { GithubSettings } from "../../settings/ui/SettingsView";
import { BitbucketSettings } from "../../settings/ui/BitbucketSettings";

type Host = "github" | "bitbucket" | "local";

const CHOICES: { id: Host; label: string; detail: string }[] = [
  {
    id: "github",
    label: "GitHub",
    detail: "Signs in through the GitHub CLI on this Mac.",
  },
  {
    id: "bitbucket",
    label: "Bitbucket",
    detail: "Signs in with your Atlassian account, the same one Jira uses.",
  },
  {
    id: "local",
    label: "Local only",
    detail: "Commits and changes from git. No pull requests.",
  },
];

/**
 * One screen after the folder pick: where the code lives, pre-selected from
 * the git remote, with that provider's existing sign-in underneath.
 */
export function AddProjectDialog({
  path,
  onChangeFolder,
  onAdd,
  onClose,
}: {
  path: string;
  onChangeFolder: () => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const [detected, setDetected] = useState<Host | null>(null);
  const [remote, setRemote] = useState("");
  const [host, setHost] = useState<Host>("local");

  useEffect(() => {
    let cancelled = false;
    void gitRemoteUrls(path)
      .catch(() => [] as string[])
      .then((remotes) => {
        if (cancelled) return;
        const found = codeHostFromRemotes(remotes);
        const next: Host =
          found === "github" || found === "bitbucket" ? found : "local";
        setRemote(remotes[0] ?? "");
        setDetected(next);
        setHost(next);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  return (
    <Modal title="Add a project" size="md" onClose={onClose} fitViewport>
      {/* A div, not a form: the Bitbucket sign-in below is its own form. */}
      <div className="flex flex-col gap-4 p-4 text-[13px]">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <p className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-content/10 px-2 text-content/80">
              <Folder className="size-3.5 shrink-0 text-content/45" />
              <span className="truncate">{prettyCwd(path)}</span>
            </p>
            <SecondaryButton onClick={onChangeFolder}>Change…</SecondaryButton>
          </div>
          <p className="truncate text-[12px] text-content/45">
            {detected === null
              ? "Reading git remote…"
              : remote
                ? `Remote ${remote}`
                : "No git remote"}
          </p>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-[13px] font-medium text-content">
            Where does your code live?
          </legend>
          <p className="text-[12px] text-content/50">
            Picked from the folder's git remote. Pull requests and checks come
            from here.
          </p>
          <div role="radiogroup" className="grid grid-cols-3 gap-2">
            {CHOICES.map((choice) => (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={host === choice.id}
                onClick={() => setHost(choice.id)}
                className="flex flex-col items-start gap-1 rounded-md border border-content/10 p-2.5 text-left hover:bg-content/5 aria-checked:border-content/30 aria-checked:bg-content/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex w-full items-center gap-1.5 font-medium text-content">
                  {choice.id === "local" ? (
                    <Folder className="size-3.5 shrink-0" />
                  ) : (
                    <InboxProviderMark
                      provider={choice.id}
                      className="size-3.5 shrink-0"
                    />
                  )}
                  {choice.label}
                  {detected === choice.id && choice.id !== "local" ? (
                    <span className="ml-auto rounded bg-content/10 px-1.5 py-0.5 text-[10px] font-normal text-content/60">
                      Detected
                    </span>
                  ) : null}
                </span>
                <span className="text-[12px] leading-snug text-content/50">
                  {choice.detail}
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        {host === "local" ? null : (
          <div className="rounded-lg border border-content/10">
            {host === "github" ? <GithubSettings /> : <BitbucketSettings />}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3 py-1.5 hover:bg-content/8 active:scale-[0.97]"
          >
            Cancel
          </button>
          <SecondaryButton onClick={onAdd}>Add project</SecondaryButton>
        </div>
      </div>
    </Modal>
  );
}
