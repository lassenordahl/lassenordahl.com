// One place the site reads and sets its scroll position. On the plain page this
// is the window's scroll. The arm view swaps in its own, because there the page
// is an object in 3D space that slides past the arm and the window never scrolls.

let impl = null;

export const setScrollImpl = (next) => {
  impl = next;
};

export const getScroll = () => (impl ? impl.get() : window.scrollY);

export const setScroll = (y) => {
  if (impl) impl.set(y, false);
  else window.scrollTo(0, y);
};

export const scrollToElement = (el) => {
  if (!el) return;
  if (impl) impl.set(impl.offsetOf(el), true);
  else el.scrollIntoView({ behavior: "smooth" });
};
