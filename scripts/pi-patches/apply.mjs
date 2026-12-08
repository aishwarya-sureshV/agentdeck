#!/usr/bin/env node
// Reapply local patches to the globally installed pi (pi-coding-agent).
// Run after ANY pi update: `pi update`, `brew upgrade`, `npm i -g`, or
// `pi update --extensions`. Idempotent: patched files are left alone.
// Exit code 1 = an anchor wasn't found (pi's code changed): re-derive the
// patch as docs/LOCAL-PATCHES.md describes, then update this script.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

function piDist() {
  const bin = realpathSync(execSync("command -v pi", { shell: "/bin/sh" }).toString().trim());
  // .../pi-coding-agent/dist/bundle/cli.js -> .../pi-coding-agent/dist
  let dir = dirname(bin);
  while (!existsSync(join(dir, "package.json")) && dir !== "/") dir = dirname(dir);
  return join(dir, "dist");
}

const PATCHES = [
  {
    name: "package-banner-at-start",
    why: "The 'Package Updates Available' banner shows only in a brand-new session, at the top; never after a turn or on resume.",
    // Bundled code (what `pi` runs). The chunk filename changes per release, so find it by content.
    find: (dist) =>
      readdirSync(join(dist, "bundle/chunks"))
        .map((f) => join(dist, "bundle/chunks", f))
        .filter((f) => readFileSync(f, "utf8").includes("showPackageUpdateNotification(packages")),
    done: "packageBannerFresh",
    edits: [
      [
        "this.checkForPackageUpdates().then(updates=>{updates.length>0&&this.showPackageUpdateNotification(updates)})",
        "((startAt,packageBannerFresh)=>this.checkForPackageUpdates().then(updates=>{updates.length>0&&packageBannerFresh&&this.showPackageUpdateNotification(updates,startAt)}))(this.chatContainer.children.length,!this.session?.state?.messages?.length)",
      ],
      [
        "showPackageUpdateNotification(packages){let updateInstruction=",
        "showPackageUpdateNotification(packages,startAt){let bannerFrom=this.chatContainer.children.length,updateInstruction=",
      ],
      [
        'this.chatContainer.addChild(new DynamicBorder(text=>theme.fg("warning",text))),this.ui.requestRender()}getAllQueuedMessages(){',
        'this.chatContainer.addChild(new DynamicBorder(text=>theme.fg("warning",text)));if(startAt!==void 0&&startAt<bannerFrom){let kids=this.chatContainer.children;kids.splice(startAt,0,...kids.splice(bannerFrom))}this.ui.requestRender()}getAllQueuedMessages(){',
      ],
    ],
  },
];

const dist = piDist();
const stamp = new Date().toISOString().slice(0, 10);
let failed = false;
for (const patch of PATCHES) {
  const files = patch.find(dist);
  if (!files.length) {
    console.error(`FAIL ${patch.name}: no file holds the anchor (pi changed). ${patch.why}`);
    failed = true;
    continue;
  }
  for (const file of files) {
    let text = readFileSync(file, "utf8");
    if (text.includes(patch.done)) {
      console.log(`ok   ${patch.name}: already applied (${file})`);
      continue;
    }
    const missing = patch.edits.filter(([before]) => text.split(before).length !== 2);
    if (missing.length) {
      console.error(`FAIL ${patch.name}: ${missing.length} anchor(s) not found exactly once in ${file}`);
      failed = true;
      continue;
    }
    const backup = join(homedir(), ".pi", `patches-backup-${patch.name}-${stamp}`);
    mkdirSync(backup, { recursive: true });
    copyFileSync(file, join(backup, file.split("/").pop()));
    for (const [before, after] of patch.edits) text = text.replace(before, () => after);
    writeFileSync(file, text);
    execSync(`node --check ${JSON.stringify(file)}`);
    console.log(`done ${patch.name}: ${file} (backup in ${backup})`);
  }
}

// Older patch scripts kept outside the repo. They target pi's unbundled dist/
// files; run them too so nothing silently drops after an update.
for (const script of ["patch-claude-style-ui.sh", "patch-preview-lines.sh"]) {
  const path = join(homedir(), ".pi", script);
  if (!existsSync(path)) continue;
  try {
    execSync(`bash ${JSON.stringify(path)}`, { stdio: "inherit" });
  } catch {
    console.error(`FAIL ${script} exited non-zero`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
