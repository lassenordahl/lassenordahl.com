// Links to one part of a post. A post with `titleLinks: true` in its frontmatter gets a small link icon after
// each "## Title": it copies /post/<slug>/#<title>, and opening that address lands on the title at once.
import { getScroll, setScroll } from "../scroll.js";

const ICON = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const LINK = ICON(
  '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'
);
const CHECK = ICON('<path d="M20 6 9 17l-5-5"/>');
const ROOM = 24; // left above a title that was jumped to, px

const slugOf = (text) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

let release = null;

/** Let go of the post: stop holding a title in place. */
export function dropTitleLinks() {
  release?.();
  release = null;
}

// Go to a title without any scrolling to watch. The pictures have no size until they arrive: until then the page may
// be too short to bring the title up, and those above would push it down. So there is spare room at the end of the
// post while they load, and the title is held where it is until they are in or the reader moves the page themselves.
function jumpTo(title, content) {
  dropTitleLinks();
  const go = () => setScroll(getScroll() + title.getBoundingClientRect().top - ROOM);
  const pictures = [...content.querySelectorAll("img")];
  for (const img of pictures) img.loading = "eager";
  content.style.paddingBottom = "100vh";
  const resized = new ResizeObserver(go);
  const moves = ["wheel", "touchstart", "pointerdown", "keydown"];
  const stop = () => {
    resized.disconnect();
    for (const type of moves) window.removeEventListener(type, stop);
  };
  release = stop;
  resized.observe(content);
  for (const type of moves) window.addEventListener(type, stop, { passive: true });
  go();
  Promise.allSettled(pictures.map((img) => img.decode())).then(() => {
    if (release !== stop) return;
    // One more frame, so the last picture's size has been laid out. Then keep only the room the page still needs
    // to stay where it is (a short last part cannot reach the top without some).
    requestAnimationFrame(() => {
      stop();
      const spare = document.documentElement.scrollHeight - window.innerHeight - getScroll();
      content.style.paddingBottom = `${Math.max(0, Math.ceil(window.innerHeight - spare))}px`;
    });
  });
}

export function addTitleLinks(content) {
  const taken = new Set();
  for (const title of content.querySelectorAll("h2")) {
    const name = title.textContent.trim();
    let id = slugOf(name) || "part";
    for (let n = 2; taken.has(id); n++) id = `${slugOf(name) || "part"}-${n}`;
    taken.add(id);
    title.id = id;

    const link = document.createElement("a");
    link.className = "title-link";
    link.href = `#${id}`;
    link.title = "Copy link";
    link.setAttribute("aria-label", `Copy link to ${name}`);
    link.innerHTML = LINK;
    let timer;
    link.addEventListener("click", async (event) => {
      // A new tab or window is the browser's business.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const url = new URL(window.location.href);
      if (!url.pathname.endsWith("/")) url.pathname += "/";
      url.hash = id;
      // Replaced, not followed: a new history entry would draw the whole post again.
      window.history.replaceState(window.history.state, "", url);
      jumpTo(title, content);
      try {
        await navigator.clipboard.writeText(url.href);
      } catch {
        return; // no clipboard here: the address bar has the link
      }
      link.innerHTML = CHECK;
      link.classList.add("is-copied");
      clearTimeout(timer);
      timer = setTimeout(() => {
        link.innerHTML = LINK;
        link.classList.remove("is-copied");
      }, 1500);
    });
    title.append(link);
  }

  const wanted = decodeURIComponent(window.location.hash.slice(1));
  const title = taken.has(wanted) && content.querySelector(`#${CSS.escape(wanted)}`);
  if (title) jumpTo(title, content);
}
