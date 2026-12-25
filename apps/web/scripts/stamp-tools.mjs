// After a build: gives every stylesheet and script a tool page links to an address that changes with its
// contents (family.css?v=1a2b3c4d). Cloudflare lets browsers keep .css and .js for four hours, so without this
// someone who was here earlier gets the new page with the old styles.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function stampHtml(html, read) {
  return html.replace(/(<(?:link|script)\b[^>]*?\s(?:href|src)=")([^"?#:]+\.(?:css|m?js))(")/g, (all, before, file, after) => {
    const body = file.startsWith("//") ? null : read(file);
    return body == null ? all : `${before}${file}?v=${createHash("sha256").update(body).digest("hex").slice(0, 8)}${after}`;
  });
}

export function stampDir(root) {
  let n = 0;
  for (const name of readdirSync(join(root, "tools"), { recursive: true })) {
    if (!name.endsWith(".html")) continue;
    const page = join(root, "tools", name), html = readFileSync(page, "utf8");
    const out = stampHtml(html, (file) => {
      const path = file.startsWith("/") ? join(root, file) : join(dirname(page), file);
      return existsSync(path) ? readFileSync(path) : null;
    });
    if (out !== html) { writeFileSync(page, out); n++; }
  }
  return n;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`stamped ${stampDir(join(dirname(process.argv[1]), "../public"))} tool pages`);
}
