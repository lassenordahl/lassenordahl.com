import "./style.css";
import "./app.css";
import "./board/board.css";
import { createIcons, Github, Info, Linkedin, Mail, Twitter } from "lucide";

import { initHero } from "./hero.js";
import { initBlog } from "./blog/index.js";
import { initBoard } from "./board/index.js";
import { scrollToElement } from "./scroll.js";

const onPostPage = window.location.pathname.startsWith('/post/');

// Only the icons the site uses, so the full icon set stays out of the bundle.
// Exposed for content that is rendered later (posts, sketch controls).
const icons = { Github, Info, Linkedin, Mail, Twitter };
window.lucide = { createIcons, icons };
createIcons({ icons });

function startHero() {
  document.getElementById("scroll-down").addEventListener("click", () => {
    scrollToElement(document.querySelector(".blog-section"));
  });

  // The hero picture is decorative. A failed GL context (common on phones
  // under memory pressure) must not take the Notes feed and the board down
  // with it.
  try {
    initHero(document.querySelector(".glow-container"));
  } catch (err) {
    console.warn("hero canvas unavailable, continuing without it:", err);
  }
}

if (!onPostPage) startHero();

// The hero photo is what the first screen waits on. Bigger downloads that are
// not on the first screen (the feed's thumbnails, the arm view's code) start
// once it has arrived, so on a slow line they do not split the bandwidth with
// it and the font. Never more than 4 s, and at once on a post page.
const hero = onPostPage ? null : document.querySelector(".glow-image");
const heroSettled =
  !hero || hero.complete
    ? Promise.resolve()
    : new Promise((resolve) => {
        hero.addEventListener("load", resolve, { once: true });
        hero.addEventListener("error", resolve, { once: true });
        setTimeout(resolve, 4000);
      });

// Initialize blog (this will call createIcons again after rendering blog content)
initBlog({ thumbnailsAfter: heroSettled });

// Initialize the image board below the Notes feed. When the site was opened on a
// post, the board and the hero start the first time the reader goes home.
if (!onPostPage) {
  initBoard();
} else {
  window.addEventListener("homeshown", () => {
    startHero();
    initBoard();
  }, { once: true });
}

// Arm view: the page floats in front of a robot arm, seen from the camera the
// arm carries. On a desktop (a mouse and a hover) the site opens in it. Esc
// leaves it, and a jog key (W A S D Q E), a right click or a right drag goes
// back in.
//
// Homepage only: never on a post, whether it was loaded directly or opened
// from the feed (client-side, so the route is checked on every navigation).
//
// Phones and tablets, and automated visitors (crawlers, headless browsers,
// AI agents driving a browser), only ever get the plain page: the arm code is
// never fetched and no key or click switches to it.
const isAgent = () =>
  navigator.webdriver === true ||
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|fetch|curl|wget|python|httpclient|axios|playwright|puppeteer|selenium|phantom|gpt|claude|anthropic|openai|perplexity|bytespider|facebookexternalhit|embedly|quora link|vkshare|w3c_validator/i.test(
    navigator.userAgent
  );
const armAllowed =
  window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
  !isAgent();

if (armAllowed) {
  const site = document.getElementById("site");
  let armView = null;
  let pending = null;

  const loadArm = () =>
    (pending ??= import(/* webpackChunkName: "arm" */ "./arm/site-view.js")
      .then(async ({ createSiteView }) => {
        armView = await createSiteView(site);
        window.armView = armView;
        return armView;
      })
      .catch((err) => {
        // No WebGL, or the chunk failed to load: the plain site carries on.
        console.warn("arm view unavailable:", err);
        pending = null;
        return null;
      }));

  const isHomepage = () => !window.location.pathname.startsWith("/post/");

  const enterArm = async () => {
    if (!isHomepage()) return;
    const view = armView ?? (await loadArm());
    // Re-check: a post may have opened while the arm code was loading.
    // Hand over the keys already held, so the first press moves the arm.
    if (view && !view.active && isHomepage()) view.enter([...held]);
  };

  // Opening a post drops the arm view. Coming back home brings it back only
  // if it was up when the post opened (or never got the chance, on a direct
  // post load), so someone who left it with Esc stays on the plain page.
  let resumeArm = true;
  window.addEventListener("postopen", () => {
    if (armView) resumeArm = armView.active;
    armView?.leave();
  });
  window.addEventListener("homeshown", () => {
    if (resumeArm) enterArm();
  });

  const held = new Set();
  // Open in the arm view. The plain page shows until it is ready. Its code
  // (three.js, ~150 KB) waits for the hero photo (see heroSettled); a key
  // press or right click before then loads it at once.
  heroSettled.then(enterArm);

  window.addEventListener("keyup", (e) => held.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("keydown", (e) => {
    if (armView?.active || !isHomepage() || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const key = e.key.toLowerCase();
    if (["w", "a", "s", "d", "q", "e"].includes(key)) {
      held.add(key);
      enterArm();
    }
  });

  // A right click opens the arm view too. On macOS the context menu opens as
  // the button goes down, so a right drag never gets to move there; taking
  // the menu here works the same everywhere. Links, form fields and
  // selected text keep the browser's own menu.
  window.addEventListener("contextmenu", (e) => {
    if (armView?.active || !isHomepage() || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target;
    if (t instanceof Element && t.closest("a, input, textarea, select, [contenteditable]")) return;
    if (String(window.getSelection?.() ?? "").trim()) return;
    e.preventDefault();
    enterArm();
  });

  let dragFrom = null;
  window.addEventListener("pointerdown", (e) => {
    dragFrom = e.button === 2 ? [e.clientX, e.clientY] : null;
  });
  window.addEventListener("pointermove", (e) => {
    if (!dragFrom || armView?.active || !isHomepage() || !(e.buttons & 2)) return;
    if (Math.hypot(e.clientX - dragFrom[0], e.clientY - dragFrom[1]) > 6) enterArm();
  });
}
