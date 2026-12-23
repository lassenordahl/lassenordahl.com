// The live examples from bloodvh's home page (https://lassenordahl.github.io/bloodvh/). The post holds the
// canvases and the code beside them; this is bloodvh's site/viewer.js, able to be taken down again.
// viewer.wasm is the one that site serves. To update it, copy it from there, and the code into the post.
import "./style.css";

const VIEWS = ["Diagonal", "Top down", "Camera"];

export function mount(root) {
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const canvases = [...root.querySelectorAll("canvas")];
  const send = (canvas, message) => worker.postMessage({ id: canvases.indexOf(canvas), ...message });

  const sizes = new ResizeObserver((entries) => {
    for (const { target, contentRect: box } of entries) send(target, { size: [Math.round(box.width), Math.round(box.height)] });
  });
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) send(target, { visible: isIntersecting });
  });

  for (const canvas of canvases) {
    const { arteries, cells, show, boxes } = canvas.dataset;
    const picture = canvas.transferControlToOffscreen();
    const start = { canvas: picture, arteries: Number(arteries), cells: Number(cells), show: Number(show), boxes: Number(boxes), still: still.matches };
    worker.postMessage({ id: canvases.indexOf(canvas), start }, [picture]);
    sizes.observe(canvas);
    seen.observe(canvas);

    // Where to look from. The first two are outside the room, and the last is the camera in it.
    let from = VIEWS[0];
    const views = document.createElement("div");
    views.className = "bloodvh-views";
    for (const name of VIEWS) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.addEventListener("click", () => {
        press(name);
        send(canvas, { from: VIEWS.indexOf(name) });
      });
      views.append(button);
    }
    const press = (name) => {
      from = name;
      for (const button of views.children) button.setAttribute("aria-pressed", button.textContent === name);
    };
    press(from);
    canvas.after(views);

    let held;
    canvas.addEventListener("pointerdown", (event) => {
      held = [event.clientX, event.clientY];
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      const box = canvas.getBoundingClientRect();
      send(canvas, { point: [((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2] });
      if (!held) return;
      // Turning the top-down view tips it over.
      if (from === "Top down") press("Diagonal");
      send(canvas, { orbit: [(held[0] - event.clientX) * 0.008, (event.clientY - held[1]) * 0.008] });
      held = [event.clientX, event.clientY];
    });
    for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, () => (held = undefined));
    canvas.addEventListener("pointerleave", () => send(canvas, { point: [2, 2] }));
  }

  const onStill = () => canvases.forEach((canvas) => send(canvas, { still: still.matches }));
  still.addEventListener("change", onStill);

  return () => {
    still.removeEventListener("change", onStill);
    sizes.disconnect();
    seen.disconnect();
    worker.terminate();
  };
}
