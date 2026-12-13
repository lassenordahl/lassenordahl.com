// Films the arm view of the home page with a virtual clock: every frame is stepped by hand and screenshotted,
// so the result is smooth whatever the machine does.  node armfilm.js <out-dir> [timeline.js]
//   env: W H DPR FPS URL, STILLS=1 (only every 15th frame, for looking)
const { chromium } = require("playwright-core");
const fs = require("fs"), path = require("path");
const W = +(process.env.W || 1280), H = +(process.env.H || 720), DPR = +(process.env.DPR || 1.5), FPS = +(process.env.FPS || 30);
const out = path.resolve(process.argv[2] || "img/armfilm");
const timeline = require(path.resolve(process.argv[3] || "armtimeline.js"));
(async () => {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true, args: ["--headless=new", "--ignore-gpu-blocklist", "--force-device-scale-factor=" + DPR] });
  const ua = (await (await b.newPage()).evaluate(() => navigator.userAgent)).replace("HeadlessChrome", "Chrome");
  const ctx = await b.newContext({ userAgent: ua, viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    // virtual clock, off until __film.start()
    const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
    let virtual = null, queue = [], id = 1e6;
    performance.now = () => (virtual === null ? realNow() : virtual);
    window.requestAnimationFrame = (fn) => { if (virtual === null) return realRaf(fn); queue.push([++id, fn]); return id; };
    const realCancel = window.cancelAnimationFrame.bind(window);
    window.cancelAnimationFrame = (n) => { queue = queue.filter(([i]) => i !== n); realCancel(n); };
    window.__film = {
      start() { virtual = realNow(); },
      step(ms) { virtual += ms; const run = queue; queue = []; for (const [, fn] of run) fn(virtual); },
      look(dx, dy) { window.dispatchEvent(new PointerEvent("pointermove", { buttons: 2, movementX: dx, movementY: dy })); },
      wheel(dy) { window.dispatchEvent(new WheelEvent("wheel", { deltaY: dy, cancelable: true })); },
    };
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("pageerror:", e.message));
  await p.goto(process.env.URL || "http://localhost:8099/");
  await p.waitForFunction(() => window.armView && window.armView.active, null, { timeout: 30000 });
  await p.waitForTimeout(2500); // fade-ins done, mirror built
  await p.mouse.move(W - 5, H - 5);
  await p.evaluate(() => window.__film.start());
  const held = new Set();
  const total = Math.round(timeline.seconds * FPS);
  let shot = 0;
  for (let f = 0; f < total; f++) {
    const t = f / FPS;
    const want = timeline.at(t, 1 / FPS); // { keys: [...], look: [dx, dy] per second, wheel: per second, press: [...] }
    for (const k of [...held]) if (!(want.keys || []).includes(k)) { await p.keyboard.up(k); held.delete(k); }
    for (const k of want.keys || []) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); }
    for (const k of want.press || []) await p.keyboard.press(k);
    await p.evaluate(([ms, look, wheel]) => {
      if (look[0] || look[1]) window.__film.look(look[0], look[1]);
      if (wheel) window.__film.wheel(wheel);
      window.__film.step(ms);
    }, [1000 / FPS, (want.look || [0, 0]).map((v) => v / FPS), (want.wheel || 0) / FPS]);
    if (process.env.STILLS && f % 15) continue;
    await p.screenshot({ path: path.join(out, `f${String(shot++).padStart(4, "0")}.png`) });
  }
  console.log(shot, "frames ->", out);
  await b.close();
})();
