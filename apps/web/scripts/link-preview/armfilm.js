// Films the arm view of the home page flying along a path (armpath.js), on a virtual clock: every frame is
// stepped by hand and screenshotted, so the film is smooth whatever the machine does.
//   node armfilm.js <out-dir> [armpath.js]      env: W H DPR FPS URL, STILLS=1 (every 15th frame, for looking)
// One lap is flown unfilmed first, so the arm is already in its stride; then a lap plus TAIL extra frames are
// kept. Cross-fading those extra frames into the start hides whatever does not repeat exactly (README.md).
const { chromium } = require("playwright-core");
const fs = require("fs"), path = require("path");
const W = +(process.env.W || 1024), H = +(process.env.H || 576), DPR = +(process.env.DPR || 2), FPS = +(process.env.FPS || 30);
const TAIL = 15;
const out = path.resolve(process.argv[2] || "frames");
const film = require(path.resolve(process.argv[3] || path.join(__dirname, "armpath.js")));
(async () => {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true, args: ["--headless=new", "--ignore-gpu-blocklist"] });
  const ua = (await (await b.newPage()).evaluate(() => navigator.userAgent)).replace("HeadlessChrome", "Chrome");
  const ctx = await b.newContext({ userAgent: ua, viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    // The virtual clock, off until __film.start(): time and animation frames move only when stepped.
    const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
    const realCancel = window.cancelAnimationFrame.bind(window);
    let virtual = null, queue = [], id = 1e6;
    performance.now = () => (virtual === null ? realNow() : virtual);
    window.requestAnimationFrame = (fn) => { if (virtual === null) return realRaf(fn); queue.push([++id, fn]); return id; };
    window.cancelAnimationFrame = (n) => { queue = queue.filter(([i]) => i !== n); realCancel(n); };
    window.__film = {
      start() { virtual = realNow(); },
      step(ms) { virtual += ms; const run = queue; queue = []; for (const [, fn] of run) fn(virtual); },
    };
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("pageerror:", e.message));
  await p.goto(process.env.URL || "http://localhost:8099/");
  await p.waitForFunction(() => window.armView && window.armView.active, null, { timeout: 30000 });
  await p.waitForTimeout(2500); // fade-ins done, the small window's copy of the page built
  await p.mouse.move(W - 3, H - 3);
  await p.evaluate(([source, T]) => {
    const fly = new Function(`return (${source.replace(/^path/, "function")})`)();
    const hero = document.querySelector(".glow-container canvas.webgl");
    let x = hero.offsetWidth / 2, y = hero.offsetHeight / 2;
    for (let n = hero; n && n.id !== "site"; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    const centre = window.armView.pagePoint(x, y);
    // a point with no size at the picture's centre: where it lands on screen is where the centre is drawn
    const mark = document.createElement("i");
    mark.style.cssText = "position:absolute;left:50%;top:50%;width:0;height:0";
    hero.parentElement.append(mark);
    let t = 0;
    window.__film.goal = null;
    window.__film.start();
    window.armView.fly((dt) => { t += dt; return (window.__film.goal = fly(t, T, centre)); });
    // how far the picture's centre is from the centre of the screen, and the head from where it was asked to be
    window.__film.error = () => {
      if (!window.__film.goal) return [0, 0]; // the view's own first frame has not come round yet
      const r = mark.getBoundingClientRect(), g = window.__film.goal.eye, h = window.armView.headPosition();
      return [Math.hypot(r.x - innerWidth / 2, r.y - innerHeight / 2), 1000 * Math.hypot(g[0] - h[0], g[1] - h[1], g[2] - h[2])];
    };
  }, [film.path.toString(), film.seconds]);
  const lap = Math.round(film.seconds * FPS);
  const step = () => p.evaluate((ms) => { window.__film.step(ms); return window.__film.error(); }, 1000 / FPS);
  for (let f = 0; f < lap; f++) await step();
  let shot = 0, worst = [0, 0];
  for (let f = 0; f < lap + TAIL; f++) {
    const e = await step();
    worst = [Math.max(worst[0], e[0]), Math.max(worst[1], e[1])];
    if (process.env.STILLS && f % 15) continue;
    await p.screenshot({ path: path.join(out, `f${String(shot++).padStart(4, "0")}.png`) });
  }
  console.log(`${shot} frames -> ${out}; lap ${lap} frames + ${TAIL} tail; picture centre off by at most ${worst[0].toFixed(1)} px, head off its path by at most ${worst[1].toFixed(1)} mm`);
  await b.close();
})();
