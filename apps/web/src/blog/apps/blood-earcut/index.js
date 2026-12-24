// The big scenes from blood-earcut's home page (https://lassenordahl.github.io/blood-earcut/). The post holds
// the canvases and the code beside them; this is blood-earcut's site/viewer.js and home.js, able to be taken
// down again. viewer.wasm and the .bin files are the ones that site serves. To update them, copy them from
// there, and the code into the post. It looks like bloodvh's examples, so it uses their styles too.
import "../bloodvh/style.css";
import "./style.css";

const count = (n) => n.toLocaleString("en");
const SAYS = {
  city: ({ parts, triangles, ms, picked }) => `${count(parts)} buildings, ${count(triangles)} triangles, made in ${ms} ms.${picked ? ` The outlined one is ${picked} m tall.` : ""}`,
  world: ({ points, parts, triangles, ms }) => `${count(parts)} polygons, ${count(points)} points, ${count(triangles)} triangles, cut in ${ms} ms.`,
  network: ({ points, parts, ms }) => `${count(points)} points and ${parts} holes, cut in ${ms} ms.`,
};
const KEYS = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] };

export function mount(root) {
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  const still = matchMedia("(prefers-reduced-motion: reduce)");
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
    const { kind, views } = canvas.dataset;
    const picture = canvas.transferControlToOffscreen();
    send(canvas, { start: { canvas: picture, kind, still: still.matches } }, [picture]);
    sizes.observe(canvas);
    seen.observe(canvas);

    canvas.addEventListener("pointermove", (event) => {
      const box = canvas.getBoundingClientRect();
      send(canvas, { point: [((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2] });
    });
    canvas.addEventListener("pointerleave", () => send(canvas, { point: [2, 2] }));
    // Only a scene with views can be turned or moved.
    if (!views) continue;

    const row = document.createElement("div");
    row.className = "bloodvh-views";
    const press = (from) => [...row.children].forEach((button, i) => button.setAttribute("aria-pressed", i === from));
    views.split(",").forEach((name, from) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.addEventListener("click", () => {
        press(from);
        send(canvas, { from });
      });
      row.append(button);
    });
    press(0);
    canvas.after(row);

    // Drags the map, or turns the city. After that it isn't in any of the views.
    const drag = (x, y) => {
      press(-1);
      send(canvas, kind === "world" ? { drag: [x, y] } : { orbit: [x * -0.008, y * 0.008] });
    };
    let held;
    canvas.addEventListener("pointerdown", (event) => {
      held = [event.clientX, event.clientY];
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!held) return;
      drag(event.clientX - held[0], event.clientY - held[1]);
      held = [event.clientX, event.clientY];
    });
    for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, () => (held = undefined));
    canvas.addEventListener("keydown", (event) => {
      if (!KEYS[event.key]) return;
      event.preventDefault();
      drag(...KEYS[event.key]);
    });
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
