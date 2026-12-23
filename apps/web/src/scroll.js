// One place the site reads and sets its scroll position. On the plain page this
// is the window's scroll. In the arm view it still is, but the page is an object
// in 3D space that follows it, so the browser cannot scroll to an element by
// itself: the arm view swaps in its own way to find where one is.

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
