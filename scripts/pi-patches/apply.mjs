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

const bundleChunks = (dist, anchor) =>
  readdirSync(join(dist, "bundle/chunks"))
    .map((f) => join(dist, "bundle/chunks", f))
    .filter((f) => readFileSync(f, "utf8").includes(anchor));

const PATCHES = [
  {
    name: "preview-lines",
    why: "Keep collapsed tool previews to three lines.",
    find: (dist) => bundleChunks(dist, "function formatFindResult("),
    edits: [
      ["var BASH_PREVIEW_LINES=5,", "var BASH_PREVIEW_LINES=3,"],
      ...[["Find", 20], ["Grep", 15], ["Ls", 20]].map(([tool, limit]) => {
        const prefix = `function format${tool}Result(result,options,theme2,showImages){let output=getTextOutput(result,showImages).trim(),text="";if(output){let lines=output.split(\`\n\`),maxLines=options.expanded?lines.length:`;
        return [prefix + limit, prefix + 3];
      }),
      ...["trimTrailingEmptyLines(renderedLines)", "trimTrailingEmptyLines2(renderedLines),totalLines=lines.length"].map((prefix) => {
        const anchor = `${prefix},maxLines=options.expanded?lines.length:`;
        return [anchor + 10, anchor + 3];
      }),
    ],
  },
  {
    name: "shell-preview-lines",
    why: "Keep collapsed interactive shell previews to three lines.",
    find: (dist) => bundleChunks(dist, "BashExecutionComponent=class"),
    edits: [["var PREVIEW_LINES=20,BashExecutionComponent=class", "var PREVIEW_LINES=3,BashExecutionComponent=class"]],
  },
  {
    name: "tool-headers",
    why: "Show Claude-style tool call headers.",
    find: (dist) => bundleChunks(dist, "function formatEditCall("),
    edits: [
      ...[["edit", "Update"], ["read", "Read"], ["write", "Write"], ["ls", "List"]].map(([tool, verb]) => [
        '${theme2.fg("toolTitle",theme2.bold("' + tool + '"))} ${pathDisplay}',
        '${theme2.fg("toolTitle",theme2.bold("' + verb + '"))+theme2.fg("toolTitle","(")}${pathDisplay}${theme2.fg("toolTitle",")")}',
      ]),
      ['theme.bold(`${prompt} ${commandDisplay}`))+timeoutSuffix', 'theme.bold(`Bash(${commandDisplay})`))+timeoutSuffix'],
      ...[["find", "Glob", 'pattern||""'], ["grep", "Grep", '`/${pattern||""}/`']].map(([tool, verb, pattern]) => [
        `theme2.fg("toolTitle",theme2.bold("${tool}"))+" "+(pattern===null?invalidArg:theme2.fg("accent",${pattern}))`,
        `theme2.fg("toolTitle",theme2.bold("${verb}"))+theme2.fg("toolTitle","(")+(pattern===null?invalidArg:theme2.fg("accent",${pattern}))+theme2.fg("toolTitle",")")`,
      ]),
    ],
  },
  {
    name: "edit-diff-summary",
    why: "Show added and removed line counts above edit diffs.",
    find: (dist) => bundleChunks(dist, "function formatEditResult("),
    edits: [
      ["function formatEditResult(", `function renderEditDiffWithSummary(diff,theme,options){
        const lines=diff.split("\\n"), added=lines.filter(line=>line.startsWith("+")).length, removed=lines.filter(line=>line.startsWith("-")).length;
        const parts=[added&&("added "+added+" line"+(added===1?"":"s")),removed&&("removed "+removed+" line"+(removed===1?"":"s"))].filter(Boolean);
        const summary=parts.join(", ");
        return (summary?theme.fg("muted","└ "+summary[0].toUpperCase()+summary.slice(1))+"\\n":"")+renderDiff(diff,options);
      }function formatEditResult(`],
      ["return renderDiff(resultDiff,{filePath:rawPath??void 0})", "return renderEditDiffWithSummary(resultDiff,theme2,{filePath:rawPath??void 0})"],
      [":renderDiff(component.preview.diff)", ":renderEditDiffWithSummary(component.preview.diff,theme2)"],
    ],
  },
  {
    name: "edit-diff-context",
    why: "Show three context lines in edit diffs.",
    find: (dist) => bundleChunks(dist, "function generateEditDiff("),
    edits: [["function generateEditDiff(path11,baseContent,newContent,replacements,contextLines=4)", "function generateEditDiff(path11,baseContent,newContent,replacements,contextLines=3)"]],
  },
  {
    name: "package-banner-at-start",
    why: "The 'Package Updates Available' banner shows only in a brand-new session, at the top; never after a turn or on resume.",
    // Bundled code (what `pi` runs). The chunk filename changes per release, so find it by content.
    find: (dist) =>
      readdirSync(join(dist, "bundle/chunks"))
        .map((f) => join(dist, "bundle/chunks", f))
        .filter((f) => readFileSync(f, "utf8").includes("showPackageUpdateNotification(packages")),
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
    if (patch.edits.every(([, after]) => text.split(after).length === 2)) {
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
