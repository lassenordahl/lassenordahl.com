/* The menu at the top of every ski lab page. Put this where the menu goes, inside <header>:
     <script src="/tools/_sdk/nav.js"></script>
   Add a new lab page to PAGES here and to /tools/index.html. */
(() => {
  const PAGES = [
    ["/tools/ski/", "Game"],
    ["/tools/ski/poses/", "Poses"],
    ["/tools/ski/play/", "Play"],
    ["/tools/ski/skis/", "Skis"],
    ["/tools/ski/snow/", "Snow"],
    ["/tools/ski/ragdoll/", "Ragdoll"],
  ];
  const style = document.createElement("style");
  style.textContent = `
    .tool-nav { display: flex; gap: 16px; min-width: 0; overflow-x: auto; scrollbar-width: none; white-space: nowrap; }
    .tool-nav::-webkit-scrollbar { display: none; }
    .tool-nav a { color: var(--ld-ink-3); text-decoration: none; padding: 4px 0; border-bottom: 1px solid transparent; }
    .tool-nav a:hover { color: var(--ld-ink); }
    .tool-nav a[aria-current] { color: var(--ld-ink); border-color: var(--ld-ink); }
    .tool-nav a:first-child { color: var(--ld-ink); }
    header > h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    header > .ld-meta { white-space: nowrap; }
    @media (max-width: 640px) { header > .ld-meta { display: none; } }
  `;
  document.head.append(style);

  const nav = document.createElement("nav");
  nav.className = "tool-nav";
  nav.setAttribute("aria-label", "Tools");
  const here = location.pathname.replace(/(index\.html)?$/, "").replace(/\/?$/, "/");
  for (const [href, name] of [["/tools/", "← Tools"], ...PAGES]) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = name;
    if (href === here) a.setAttribute("aria-current", "page");
    nav.append(a);
  }
  document.currentScript.replaceWith(nav);
  // On a phone the menu scrolls sideways: start with the current page in view.
  const current = nav.querySelector("[aria-current]");
  if (current) nav.scrollLeft = current.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + current.offsetWidth / 2;
})();
