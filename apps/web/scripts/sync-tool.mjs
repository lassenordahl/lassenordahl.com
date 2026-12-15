#!/usr/bin/env node
// Copy a tool page from its own repo into apps/web/static/tools/<tool>/, so the
// site serves it at lassenordahl.com/tools/<tool>/. The tool's repo stays the
// source of truth: this only copies files and makes a few checked edits
// (stylesheet path, the state shim, wording), never the page's logic.
//
//   node apps/web/scripts/sync-tool.mjs skigame [path/to/source/dir]
//   node apps/web/scripts/sync-tool.mjs --design-language [path/to/design-language]
//
// With no path, the source repo is cloned or pulled into ~/.cache/ld-tools/.
// Add a tool by adding an entry to TOOLS (see /tools/AGENTS.md).

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const toolsDir = path.resolve(here, "../static/tools");
const cacheDir = path.join(os.homedir(), ".cache", "ld-tools");

const TOOLS = {
  skigame: {
    repo: "lassenordahl/skigame",
    dir: "lookbook", // inside the repo
    skip: ["vendor"], // the repo's own design-language copy; the site serves /tools/_ld/ld.css
    // The page was written for a claude.ai artifact's db. The shim stores its docs here, renaming
    // these so agents find them at /tools/skigame/state, /moves and /snapshots; other paths keep their names.
    shim: { "mountain/current": "state/current", "mountain/moves": "moves/current", "mountain-snapshots": "snapshots" },
    edits: [
      ["vendor/design-language/dist/ld.css", "/tools/_ld/ld.css"],
      ["Saved in this browser and to the artifact", "Saved in this browser and to lassenordahl.com"],
      ["The artifact copy failed; it retries on the next change.", "The lassenordahl.com copy didn't save (read-only? unlock in the corner); it retries on the next change."],
      ["Connecting to the artifact…", "Connecting to lassenordahl.com…"],
      ["The artifact copy isn't answering yet.", "lassenordahl.com isn't answering yet."],
      ["The artifact copy isn't available.", "lassenordahl.com isn't available."],
    ],
  },
};

const DESIGN_LANGUAGE = { repo: "lassenordahl/design-language" };

function checkout(repo, given) {
  if (given) return path.resolve(given);
  const dst = path.join(cacheDir, repo.split("/")[1]);
  if (fs.existsSync(path.join(dst, ".git"))) execFileSync("git", ["-C", dst, "pull", "--ff-only", "-q"], { stdio: "inherit" });
  else {
    fs.mkdirSync(cacheDir, { recursive: true });
    execFileSync("gh", ["repo", "clone", repo, dst, "--", "-q"], { stdio: "inherit" });
  }
  return dst;
}

function syncDesignLanguage(given) {
  const src = checkout(DESIGN_LANGUAGE.repo, given);
  let css = fs.readFileSync(path.join(src, "dist/ld.css"), "utf8");
  // The site already serves Berkeley Mono at /fonts/; never copy the font files.
  const before = css;
  css = css.replace(/url\(\.\.\/fonts\//g, "url(/fonts/");
  if (css === before) console.warn("design-language: no ../fonts/ urls found; check ld.css");
  const out = path.join(toolsDir, "_ld");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "ld.css"), `/* Synced from github.com/${DESIGN_LANGUAGE.repo} dist/ld.css by apps/web/scripts/sync-tool.mjs. Edit there. */\n` + css);
  console.log("synced design-language → static/tools/_ld/ld.css");
}

function syncTool(name, given) {
  const cfg = TOOLS[name];
  if (!cfg) throw new Error(`unknown tool ${name}; add it to TOOLS in ${path.relative(process.cwd(), fileURLToPath(import.meta.url))}`);
  const src = given ? path.resolve(given) : path.join(checkout(cfg.repo), cfg.dir);
  const dst = path.join(toolsDir, name);
  if (!fs.existsSync(path.join(src, "index.html"))) throw new Error(`no index.html in ${src}`);

  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (p) => {
      const rel = path.relative(src, p);
      return !cfg.skip.some((s) => rel === s || rel.startsWith(s + path.sep)) && path.basename(p) !== ".DS_Store";
    },
  });

  let html = fs.readFileSync(path.join(src, "index.html"), "utf8");
  for (const [from, to] of cfg.edits) {
    if (!html.includes(from)) console.warn(`${name}: edit not applied, text not found: ${JSON.stringify(from)}`);
    html = html.split(from).join(to);
  }
  const commit = (() => {
    try { return execFileSync("git", ["-C", src, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "unknown"; }
  })();
  const banner = `<!-- Synced from github.com/${cfg.repo} ${cfg.dir}/ @ ${commit} by apps/web/scripts/sync-tool.mjs. Edit it there, not here. -->`;
  const shim =
    `<script src="/tools/_sdk/tool-state.js"></script>\n` +
    `<script>ToolState.installClaudeShim(${JSON.stringify(name)}, ${JSON.stringify(cfg.shim)}); ToolState.mountBadge();</script>\n`;
  const anchor = html.indexOf('<script type="module">');
  if (anchor < 0) throw new Error(`${name}: no <script type="module"> to put the state shim before`);
  html = html.slice(0, anchor) + shim + html.slice(anchor);
  html = html.replace(/^(<!doctype html>)/i, `$1\n${banner}`);
  fs.writeFileSync(path.join(dst, "index.html"), html);
  console.log(`synced ${name} (${commit}) → static/tools/${name}/`);
}

const [arg, given] = process.argv.slice(2);
if (!arg) {
  console.error("usage: sync-tool.mjs <tool> [source dir] | --design-language [dir]");
  process.exit(1);
}
if (arg === "--design-language") syncDesignLanguage(given);
else syncTool(arg, given);
