#!/usr/bin/env node

// Builds src/blog/posts.json from the frontmatter of content/blog/*.md.
//
// Runs before webpack (dev and build). posts.json is generated and gitignored:
// the Markdown files are the source of truth, so a new post is one new file.
// A post with bad frontmatter fails the build instead of shipping a broken feed.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePost, validatePost, toIndexEntry } from "./post-format.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = path.join(rootDir, "content", "blog");
const outPath = path.join(rootDir, "src", "blog", "posts.json");

const posts = [];
const problems = [];
let hidden = 0;

for (const file of fs.readdirSync(contentDir).sort()) {
  if (!file.endsWith(".md")) continue;
  const slug = file.slice(0, -3);
  const { meta } = parsePost(fs.readFileSync(path.join(contentDir, file), "utf-8"));
  const errors = validatePost(slug, meta);
  if (errors.length) {
    problems.push(`  content/blog/${file}: ${errors.join("; ")}`);
    continue;
  }
  if (meta.hidden) {
    hidden++;
    continue;
  }
  const entry = toIndexEntry(slug, meta);
  // The feed shows thumbnails at 120 x 80. A small copy beside the picture
  // (<name>.thumb.webp, 240 px tall at most) is used there when it exists,
  // so the feed does not download every full-size picture.
  if (entry.thumbnail?.startsWith("/")) {
    const small = entry.thumbnail.replace(/\.[a-z0-9]+$/i, ".thumb.webp");
    const file = path.join(rootDir, "static", small);
    // The hash gets a changed picture past browsers that kept the old one.
    if (fs.existsSync(file)) {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
      entry.thumbnailSmall = `${small}?${hash}`;
    }
  }
  posts.push(entry);
}

if (problems.length) {
  console.error(`Invalid blog posts:\n${problems.join("\n")}`);
  process.exit(1);
}

// Newest first, slug as a tiebreak, so the output is stable.
posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

const json = `${JSON.stringify(posts, null, 2)}\n`;
const previous = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf-8") : "";
if (json !== previous) fs.writeFileSync(outPath, json);
console.log(`posts index: ${posts.length} posts${hidden ? `, ${hidden} hidden` : ""} -> src/blog/posts.json`);
