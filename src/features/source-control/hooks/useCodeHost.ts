import { useEffect, useState } from "react";
import { gitRemoteUrls } from "../../../platform/tauri/fs";
import { pathKey } from "../../../shared/lib/paths";
import { isRemoteProjectPath } from "../../projects/model/recents";
import { codeHostFromRemotes, type CodeHost } from "../model/codeHost";

const hostByPath = new Map<string, CodeHost | null>();

/** The project's code host from its git remotes; null for local-only repos. */
export function useCodeHost(cwd: string | undefined): CodeHost | null {
  const key = cwd && cwd !== "~" ? pathKey(cwd) : "";
  const [host, setHost] = useState(() => hostByPath.get(key) ?? null);
  useEffect(() => {
    setHost(hostByPath.get(key) ?? null);
    if (!key || !cwd || isRemoteProjectPath(cwd) || hostByPath.has(key)) return;
    let cancelled = false;
    void gitRemoteUrls(cwd)
      .then((remotes) => {
        const next = codeHostFromRemotes(remotes);
        hostByPath.set(key, next);
        if (!cancelled) setHost(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cwd, key]);
  return host;
}
