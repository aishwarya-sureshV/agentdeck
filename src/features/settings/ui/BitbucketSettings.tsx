import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { SecondaryButton } from "../../../shared/ui/SecondaryButton";
import { PrivateEmail } from "../../../shared/ui/PrivateEmail";
import { clearInboxCache } from "../../inbox/model/githubTasks";
import { jiraConnected } from "../../inbox/model/jira";
import {
  bitbucketConnected,
  disconnectBitbucket,
  saveBitbucketConfig,
  type BitbucketStatus,
} from "../../inbox/model/bitbucket";

const API_TOKENS_URL =
  "https://id.atlassian.com/manage-profile/security/api-tokens";

/** Cloud uses the Atlassian email + API token pair; Data Center a token only. */
export function isBitbucketCloudUrl(url: string): boolean {
  const host = url
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .split(/[/:]/)[0]
    .toLowerCase();
  return !host || /^(www\.|api\.)?bitbucket\.org$/.test(host);
}

// Same form and actions as JiraSettings, so the two Atlassian sign-ins match.
export function BitbucketSettings() {
  const [status, setStatus] = useState<BitbucketStatus | null>(null);
  const [jira, setJira] = useState(false);
  const [url, setUrl] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cloud = isBitbucketCloudUrl(url);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([bitbucketConnected(), jiraConnected()])
      .then(([bitbucket, jiraStatus]) => {
        if (cancelled) return;
        if (bitbucket.status === "fulfilled") setStatus(bitbucket.value);
        else setError(String(bitbucket.reason));
        setJira(
          jiraStatus.status === "fulfilled" && jiraStatus.value.connected,
        );
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (save: () => Promise<BitbucketStatus>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await save());
      setToken("");
      clearInboxCache();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const ready = token.trim() && (!cloud || email.trim());

  return (
    <div className="px-4 py-3.5">
      {checking ? (
        <p className="text-[12px] text-content/45">
          Checking Bitbucket connection…
        </p>
      ) : status?.connected ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-[12px] text-content/65">
            <p className="break-all">{status.url}</p>
            {status.email ? (
              <p className="flex min-w-0">
                <PrivateEmail key={status.email} email={status.email} />
              </p>
            ) : null}
          </div>
          <SecondaryButton
            onClick={() => void run(() => disconnectBitbucket(status.url))}
            disabled={busy}
          >
            {busy ? "Disconnecting" : "Disconnect"}
          </SecondaryButton>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (ready)
              void run(() => saveBitbucketConfig({ url, email, token }));
          }}
          className="flex flex-col gap-3"
        >
          <p className="text-[12px] leading-relaxed text-content/45">
            Bitbucket Cloud signs in with your Atlassian email and an API token,
            like Jira. For Data Center, enter its URL and an HTTP access token.
            Disconnect deletes the saved credentials.
          </p>
          {(
            [
              {
                label: "Bitbucket URL",
                value: url,
                set: setUrl,
                type: "text",
                placeholder: "bitbucket.org or your Data Center URL",
                required: false,
              },
              ...(cloud
                ? [
                    {
                      label: "Atlassian email",
                      value: email,
                      set: setEmail,
                      type: "email",
                      placeholder: "you@example.com",
                      required: true,
                    },
                  ]
                : []),
              {
                label: cloud ? "Bitbucket API token" : "HTTP access token",
                value: token,
                set: setToken,
                type: "password",
                placeholder: cloud ? "API token" : "Access token",
                required: true,
              },
            ] as const
          ).map((field) => (
            <label
              key={field.label}
              className="flex flex-col gap-1 text-[12px] text-content/65"
            >
              {field.label}
              <input
                aria-label={field.label}
                type={field.type}
                value={field.value}
                onChange={(event) => field.set(event.target.value)}
                placeholder={field.placeholder}
                disabled={busy}
                required={field.required}
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-full rounded-md border border-content/10 bg-transparent px-2 text-content outline-none focus:border-content/20"
              />
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <SecondaryButton type="submit" disabled={busy || !ready}>
              {busy ? "Connecting" : "Connect"}
            </SecondaryButton>
            {cloud && jira ? (
              <SecondaryButton
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    saveBitbucketConfig({
                      url,
                      email: "",
                      token: "",
                      useJira: true,
                    }),
                  )
                }
              >
                Use my Jira account
              </SecondaryButton>
            ) : null}
            {cloud ? (
              <button
                type="button"
                onClick={() => void openUrl(API_TOKENS_URL)}
                className="text-[12px] text-content/65 hover:text-content"
              >
                Create API token
              </button>
            ) : null}
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-3 text-[12px] text-red-400/90">
          {error}
        </p>
      ) : null}
    </div>
  );
}
