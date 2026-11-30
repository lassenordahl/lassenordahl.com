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

if (!onPostPage) {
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

// Initialize blog (this will call createIcons again after rendering blog content)
initBlog();

// Initialize the image board below the Notes feed (skip on post detail pages)
if (!onPostPage) {
  initBoard();
}

// Arm view. The page loads as the plain site; the first jog key (W A S D Q E),
// a right click or a drag with the right mouse button swaps to the view from a robot arm's
// camera, with the page floating in front of it.
//
// Its code is kept out of the page's own bundle. On a device with a mouse it
// is fetched and set up once the page has settled, so that the first key press
// swaps views at once; elsewhere it is only fetched if asked for.
{
  const site = document.getElementById("site");
  let armView = null;
  let pending = null;

  const loadArm = () =>
    (pending ??= import(/* webpackChunkName: "arm" */ "./arm/site-view.js")
      .then(({ createSiteView }) => {
        armView = createSiteView(site);
        window.armView = armView;
        return armView;
      })
      .catch((err) => {
        // No WebGL, or the chunk failed to load: the plain site carries on.
        console.warn("arm view unavailable:", err);
        pending = null;
        return null;
      }));

  const enterArm = async () => {
    const view = armView ?? (await loadArm());
    // Hand over the keys already held, so the first press moves the arm.
    if (view && !view.active) view.enter([...held]);
  };

  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    const warm = () => (window.requestIdleCallback || setTimeout)(loadArm, { timeout: 4000 });
    if (document.readyState === "complete") warm();
    else window.addEventListener("load", warm, { once: true });
  }

  const held = new Set();
  window.addEventListener("keyup", (e) => held.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("keydown", (e) => {
    if (armView?.active || e.ctrlKey || e.metaKey || e.altKey) return;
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
  // the menu here works the same everywhere. Links, pictures, form fields and
  // selected text keep the browser's own menu.
  window.addEventListener("contextmenu", (e) => {
    if (armView?.active || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target;
    if (t instanceof Element && t.closest("a, img, video, input, textarea, select, [contenteditable]")) return;
    if (String(window.getSelection?.() ?? "").trim()) return;
    e.preventDefault();
    enterArm();
  });

  let dragFrom = null;
  window.addEventListener("pointerdown", (e) => {
    dragFrom = e.button === 2 ? [e.clientX, e.clientY] : null;
  });
  window.addEventListener("pointermove", (e) => {
    if (!dragFrom || armView?.active || !(e.buttons & 2)) return;
    if (Math.hypot(e.clientX - dragFrom[0], e.clientY - dragFrom[1]) > 6) enterArm();
  });
}
