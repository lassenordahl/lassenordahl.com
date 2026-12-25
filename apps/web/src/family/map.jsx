// The map pane: OpenFreeMap's free vector tiles (no key, attribution required) in this page's colours,
// with the family's places, old pictures and one person's journey on top.
import { useEffect, useMemo, useRef, useState } from "react";
import { calm, Icon, Pic, useSize } from "./bits.jsx";
import { date, lang, shorter, t } from "./lang.mjs";
import { first, yearOf } from "./model.mjs";
import { shade, token } from "./tokens.mjs";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

// One name for each place: seas and countries in the language of the page, towns in their own.
const named = (id) => ["coalesce", ...(/water|country/.test(id) ? [...(lang() === "no" ? ["name:nb", "name:no"] : []), "name_en", "name:en"] : []).map((k) => ["get", k]), ["get", "name:latin"], ["get", "name"]];

// Positron with the colours of this page, and without the things that have nothing to do with a family.
function repaint(style) {
  const PAPER = Object.fromEntries(["land", "park", "wood", "water", "town", "road", "edge", "border", "ink", "sea"].map((k) => [k, token(`map-${k}`)]));
  style.layers = style.layers.filter((l) => !/shield|airport|aeroway|railway|highway-name|building|state/.test(l.id));
  for (const l of style.layers) {
    if (l.layout?.["text-field"]) l.layout["text-field"] = named(l.id);
    const p = (l.paint ??= {}), set = (o) => Object.assign(p, o);
    if (l.id === "background") set({ "background-color": PAPER.land });
    else if (l.id === "water") set({ "fill-color": PAPER.water });
    else if (l.id === "park") set({ "fill-color": PAPER.park });
    else if (l.id === "landcover_wood") set({ "fill-color": PAPER.wood, "fill-opacity": .7 });
    else if (l.id === "landuse_residential") set({ "fill-color": PAPER.town });
    else if (l.id === "waterway") set({ "line-color": PAPER.water });
    else if (/^boundary/.test(l.id)) set({ "line-color": PAPER.border });
    else if (l["source-layer"] === "transportation" && l.type === "line") set({ "line-color": /casing|subtle/.test(l.id) ? PAPER.edge : PAPER.road });
    else if (/^water.*label/.test(l.id)) set({ "text-color": PAPER.sea, "text-halo-color": "rgba(255,255,255,.6)" });
    else if (l.type === "symbol") set({ "text-color": PAPER.ink, "text-halo-color": PAPER.land, "text-halo-width": 1.6 });
  }
  return style;
}

// The way between two places, bent a little so a journey there and back shows as two lines.
function arc([x1, y1], [x2, y2], n = 40) {
  const cx = (x1 + x2) / 2 + (y2 - y1) * .22, cy = (y1 + y2) / 2 - (x2 - x1) * .12;
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]; });
}

export function FamilyMap({ m, person, place, again, onPlace }) {
  const box = useRef(null), map = useRef(null), els = useRef(new Map()), last = useRef(null);
  const [ready, setReady] = useState(false), [problem, setProblem] = useState(null), [laid, setLaid] = useState({}), [W, H] = useSize(box);

  // What is on the map now: a person's stops, or every place.
  const pins = useMemo(() => {
    const stops = person ? m.tracks.get(person) ?? [] : null, out = [];
    const range = person ? m.spans.get(person) : null;
    for (const p of m.places.values()) {
      if (p.lat == null) continue;
      const mine = stops?.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => s.place === p.id) ?? [];
      const named = person && !mine.length && m.folk.get(p.id).includes(person);
      const folk = m.folk.get(p.id);
      const on = person ? mine.length > 0 || named : folk.length > 0;
      const near = m.ranked(p.id, range).filter((f) => !m.ofPeople(f));
      const sides = new Map();
      for (const id of person ? [person] : folk) sides.set(m.sideOf(id), (sides.get(m.sideOf(id)) ?? 0) + 1);
      const side = [...sides].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
      let note = folk.length === 1 ? t("{n} person", { n: 1 }) : t("{n} people", { n: folk.length });
      if (person) note = mine.map((s) => (s.year === s.to ? s.year : `${s.year}–${s.to}`)).slice(0, 2).join(", ") + (mine.length > 2 ? " …" : "") || t("Year unknown");
      out.push({ id: p.id, p, on: on || p.id === place, side, note, numbers: mine.map((s) => s.n), maybe: mine.length > 0 && mine.every((s) => s.maybe), photo: near[0], more: near.length - 1,
        weight: (p.id === place ? 1e6 : 0) + (on ? 1e4 : 0) + (mine.length ? 1e3 - mine[0].n : 0) + (near[0] && !near[0].modern ? 40 : 0) + folk.length });
    }
    return out.sort((a, b) => b.weight - a.weight);
  }, [m, person, place]);

  // One map for as long as the page is open.
  useEffect(() => {
    let gone = false, made;
    (async () => {
      const [{ default: maplibre }, res] = await Promise.all([
        import(/* webpackChunkName: "family-map" */ "./maplibre.js"),
        fetch(STYLE).then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
      if (gone) return;
      if (!res) setProblem("The map background couldn't load. The places are still here.");
      const style = res ? repaint(res) : { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": token("map-land") } }] };
      made = new maplibre.Map({ container: box.current, style, center: [13, 60], zoom: 3.4, minZoom: 1.4, maxZoom: 13, attributionControl: { compact: false }, dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false });
      made.touchZoomRotate.disableRotation();
      made.on("load", () => {
        made.addSource("way", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const line = (id, paint, filter) => made.addLayer({ id, type: "line", source: "way", layout: { "line-cap": "round", "line-join": "round" }, paint, ...(filter && { filter }) });
        line("way-back", { "line-color": "#fff", "line-width": 5, "line-opacity": .9 });
        line("way-sure", { "line-color": ["get", "color"], "line-width": 2.2 }, ["!", ["get", "maybe"]]);
        line("way-maybe", { "line-color": ["get", "color"], "line-width": 2.2, "line-dasharray": [.5, 2] }, ["get", "maybe"]);
        map.current = made;
        setReady(true);
      });
    })().catch(() => setProblem("This browser can't show the map."));
    return () => { gone = true; map.current = null; made?.remove(); };
  }, []);

  useEffect(() => { if (ready) for (const l of map.current.getStyle().layers) if (l.layout?.["text-field"]) map.current.setLayoutProperty(l.id, "text-field", named(l.id)); }, [ready, m]);

  // Pins follow the map as it moves. Their pictures are laid out again when it stops.
  const lay = useRef(); lay.current = () => {
    const mp = map.current;
    if (!mp) return;
    const spots = pins.map((p) => ({ ...p, ...mp.project([p.p.lon, p.p.lat]) })), taken = [], out = {};
    const hit = (r) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
    const inside = (r) => r[0] > 6 && r[1] > 6 && r[2] < W - 6 && r[3] < H - 28 && !(r[2] > W - 52 && r[3] > H - 116);
    for (const s of spots) if (s.on) taken.push([s.x - 12, s.y - 12, s.x + 12, s.y + 12]);
    for (const s of spots) {
      if (!s.on || s.x < -20 || s.y < -20 || s.x > W + 20 || s.y > H + 20) continue;
      const tries = s.photo ? [["card", 108, 106], ["label", 104, 38]] : [["label", 104, 38]];
      find: for (const [kind, w, h] of tries) for (const far of [1, 1.7, 2.5]) {
        if (kind === "label" && far > 1.7) continue;
        const dx = (w / 2 + 13) * far, dy = (h / 2 + 13) * far;
        for (const [ox, oy] of [[0, -dy], [dx, 0], [-dx, 0], [dx * .8, -dy * .8], [-dx * .8, -dy * .8], [0, dy], [dx * .8, dy * .8], [-dx * .8, dy * .8]]) {
          const r = [s.x + ox - w / 2, s.y + oy - h / 2, s.x + ox + w / 2, s.y + oy + h / 2];
          if (!inside(r) || hit(r)) continue;
          taken.push([r[0] - 5, r[1] - 5, r[2] + 5, r[3] + 5]);
          out[s.id] = { kind, ox, oy, w, h };
          break find;
        }
      }
    }
    setLaid(out);
  };
  const follow = useRef(); follow.current = () => {
    const mp = map.current;
    if (!mp) return;
    for (const p of pins) { const el = els.current.get(p.id), at = mp.project([p.p.lon, p.p.lat]); if (el) el.style.transform = `translate(${at.x}px,${at.y}px)`; }
  };
  useEffect(() => {
    if (!ready) return;
    const mp = map.current, move = () => follow.current(), stop = () => { follow.current(); lay.current(); };
    mp.on("move", move); mp.on("moveend", stop); mp.on("resize", stop);
    return () => { mp.off("move", move); mp.off("moveend", stop); mp.off("resize", stop); };
  }, [ready]);
  useEffect(() => { if (ready) { follow.current(); lay.current(); } }, [ready, pins, W, H]);

  function fit(ids, now) {
    const at = ids.map((id) => m.places.get(id)).filter((p) => p?.lat != null), mp = map.current;
    if (!at.length || !mp || !W) return;
    last.current = ids;
    const lon = at.map((p) => p.lon), lat = at.map((p) => p.lat), side = Math.min(110, W * .2), up = Math.min(150, H * .24);
    mp.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], { padding: { left: side, right: side, top: up, bottom: Math.min(80, H * .14) }, maxZoom: at.length === 1 ? 7.2 : 9, duration: now || calm() ? 0 : 1400, essential: true });
  }
  // The start: Europe. Places far off are there when you zoom out.
  const europe = useMemo(() => [...m.places.values()].filter((p) => p.lon > -30).map((p) => p.id), [m]);
  const wanted = place ? [place] : person ? pins.filter((p) => p.on).map((p) => p.id) : europe;
  const key = `${place}|${person}|${again}`, first1 = useRef(true);
  useEffect(() => { if (ready) { fit(wanted.length ? wanted : europe, first1.current); first1.current = false; } }, [ready, key]);
  // Give the pane a new size and it shows the same places again.
  useEffect(() => { if (ready && last.current) { const t = setTimeout(() => { map.current?.resize(); fit(last.current, true); }, 160); return () => clearTimeout(t); } }, [ready, W, H]);

  // Draw the journey, a little at a time.
  useEffect(() => {
    if (!ready) return;
    const src = map.current.getSource("way"), stops = (person && m.tracks.get(person)) || [], color = shade(person ? m.sideOf(person) : 0);
    const legs = stops.slice(1).map((s, i) => { const a = m.places.get(stops[i].place), b = m.places.get(s.place); return { maybe: s.maybe || stops[i].maybe, pts: arc([a.lon, a.lat], [b.lon, b.lat]) }; });
    const draw = (t) => { src.setData({ type: "FeatureCollection", features: legs.flatMap((l, i) => { const n = Math.min(l.pts.length, Math.ceil((t * legs.length - i) * l.pts.length)); return n < 2 ? [] : [{ type: "Feature", properties: { color, maybe: l.maybe }, geometry: { type: "LineString", coordinates: l.pts.slice(0, n) } }]; }) }); };
    if (calm() || !legs.length) { draw(1); return; }
    let raf; const t0 = performance.now() + 700, long = 700 * Math.min(4, legs.length);
    const tick = (now) => { const t = Math.max(0, Math.min(1, (now - t0) / long)); draw(t); if (t < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, person, m]);

  const p = person && m.people.get(person);
  const none = p && !pins.some((x) => x.on);
  return (
    <section className="map" aria-label={t("Map")}>
      <div className="map-box" ref={box} />
      <div className="pins" hidden={!ready}>
        {pins.map((x) => {
          const l = x.on && laid[x.id], whole = m.placeName(x.id), name = whole.split(",")[0];
          return (
            <div key={x.id} ref={(el) => { if (el) els.current.set(x.id, el); else els.current.delete(x.id); }} className={`pin side-${x.side} ${x.on ? "" : "off"} ${x.maybe ? "is-maybe" : ""} ${x.id === place ? "chosen" : ""} ${l ? "has-label" : ""}`}>
              {l && <svg className="string" aria-hidden="true"><path d={`M0 0L${l.ox} ${l.oy}`} /></svg>}
              <button className="spot" tabIndex={x.on ? 0 : -1} aria-label={`${whole}${x.on ? `, ${x.note}` : ""}`} title={whole} onClick={() => onPlace(x.id)}>{x.numbers[0] ?? ""}</button>
              {l && (
                <button className={`tile-pin ${l.kind}`} tabIndex={-1} aria-hidden="true" style={{ width: l.w, height: l.h, left: l.ox - l.w / 2, top: l.oy - l.h / 2 }} onClick={() => onPlace(x.id)}>
                  {l.kind === "card" && <span className="shot"><Pic file={x.photo.file} alt="" /><i className={x.photo.modern ? "modern" : ""}>{x.photo.modern ? t("Today") : yearOf(x.photo.year) ? shorter(date(x.photo.year)) : t("Old picture")}</i></span>}
                  <b>{name}</b><small>{x.maybe && `${t("Maybe")}. `}{x.note}</small>
                </button>
              )}
            </div>
          );
        })}
      </div>
      {!ready && !problem && <p className="map-note">{t("Opening the map…")}</p>}
      {problem && <p className="map-note">{t(problem)}</p>}
      {none && <p className="map-note">{t("No places are known for {name} yet.", { name: first(p) })}</p>}
      <div className="zoom">
        <button className="btn sq" aria-label={t("Zoom in")} onClick={() => map.current?.zoomIn()}><Icon name="plus" size={18} /></button>
        <button className="btn sq" aria-label={t("Zoom out")} onClick={() => map.current?.zoomOut()}><Icon name="minus" size={18} /></button>
      </div>
    </section>
  );
}
