// Two scenes from blood-meshoptimizer's home page (https://lassenordahl.github.io/blood-meshoptimizer/). The post
// holds the canvases, the slider and the code; this is blood-meshoptimizer's site/home.js, able to be taken down
// again. viewer.wasm and heart.bin are the ones that site serves. To update them, copy them from there, and the
// code into the post. It looks like bloodvh's examples, so it uses their styles too.
import "../bloodvh/style.css";
import "./style.css";

const ALL = 199994, FEWEST = 500;
const count = (n) => n.toLocaleString("en");
const percent = (millionths) => `${(millionths / 1e4).toFixed(2)}%`;
const SAYS = {
  heart: ({ ms, counts }) => `Error ${percent(counts[3])}, simplified in ${Math.round(ms)} ms.`,
  levels: ({ ms, counts }) => `${counts.slice(0, 5).map(count).join(", ")} triangles, made in ${Math.round(ms)} ms. The last one's error is ${percent(counts[14])}.`,
};
const KEYS = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] };

export function mount(root) {
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  const canvases = [...root.querySelectorAll("canvas")];
  const stats = canvases.map((canvas) => root.querySelector(`.stats[data-of="${canvas.dataset.kind}"]`));
  const send = (canvas, message, move = []) => worker.postMessage({ id: canvases.indexOf(canvas), ...message }, move);

  worker.addEventListener("message", ({ data }) => {
    stats[data.id].textContent = SAYS[canvases[data.id].dataset.kind](data);
  });

  const sizes = new ResizeObserver((entries) => {
    for (const { target, contentRect: box } of entries) send(target, { size: [Math.round(box.width), Math.round(box.height)] });
  });
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) send(target, { visible: isIntersecting });
  });

  for (const canvas of canvases) {
    const picture = canvas.transferControlToOffscreen();
    send(canvas, { start: { canvas: picture, kind: canvas.dataset.kind } }, [picture]);
    sizes.observe(canvas);
    seen.observe(canvas);

    const turn = (x, y) => send(canvas, { orbit: [x * -0.008, y * 0.008] });
    let held;
    canvas.addEventListener("pointerdown", (event) => {
      held = [event.clientX, event.clientY];
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!held) return;
      turn(event.clientX - held[0], event.clientY - held[1]);
      held = [event.clientX, event.clientY];
    });
    for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, () => (held = undefined));
    canvas.addEventListener("keydown", (event) => {
      if (!KEYS[event.key]) return;
      event.preventDefault();
      turn(...KEYS[event.key]);
    });
  }

  // From every triangle on the left to 500 on the right. Each step removes the same share of them.
  const slider = root.querySelector("input"), shown = root.querySelector("label b");
  const want = () => {
    const triangles = Math.round(ALL * (FEWEST / ALL) ** (slider.value / slider.max));
    shown.textContent = count(triangles);
    slider.setAttribute("aria-valuetext", `${count(triangles)} triangles`);
    send(canvases[0], { want: triangles });
  };
  slider.addEventListener("input", want);
  want();

  return () => {
    sizes.disconnect();
    seen.disconnect();
    worker.terminate();
  };
}
