// Small pieces used all over the page.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ALargeSmall, ArrowLeft, ArrowRight, BookOpen, ChevronLeft, ChevronRight, CircleQuestionMark, Columns2, ExternalLink, Highlighter, House, Images, Map as MapIcon, MapPin, Minus, Plus, Scan, Search, TreeDeciduous, X, ZoomIn } from "lucide";
import { pictureUrl, small } from "./vault.mjs";
import { CONFIDENCE } from "./model.mjs";
import { t } from "./lang.mjs";

const ICONS = { text: ALargeSmall, back: ArrowLeft, next: ArrowRight, book: BookOpen, left: ChevronLeft, right: ChevronRight, ask: CircleQuestionMark, both: Columns2, out: ExternalLink, home: House, marks: Highlighter, pictures: Images, map: MapIcon, pin: MapPin, minus: Minus, plus: Plus, fit: Scan, search: Search, tree: TreeDeciduous, close: X, zoom: ZoomIn };
export function Icon({ name, size = 22 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name].map(([Tag, attrs], i) => <Tag key={i} {...attrs} />)}
    </svg>
  );
}

// The address of a picture once it has been read (and decrypted, on the public site).
export function usePicture(file, wanted = true) {
  const [got, setGot] = useState({});
  useEffect(() => {
    if (!file || !wanted) return;
    let on = true;
    pictureUrl(file).then((src) => on && setGot({ file, src }), () => on && setGot({ file, failed: true }));
    return () => { on = false; };
  }, [file, wanted]);
  return got.file === file ? got : {};
}

// A picture that is only read when it comes near the screen. `size` holds its place until then.
export function Pic({ file, alt = "", size, full, className = "", ...rest }) {
  const ref = useRef(null), [near, setNear] = useState(false), [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: "400px", scrollMargin: "600px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const { src, failed } = usePicture(full ? file : small(file), near);
  return <img ref={ref} src={src} alt={failed ? t("{alt} (this picture could not be loaded)", { alt }) : alt} width={size?.[0]} height={size?.[1]} draggable="false" onLoad={() => setLoaded(true)} className={`pic ${loaded ? "in" : ""} ${className}`} {...rest} />;
}

// A small picture of someone, for those who have one.
export function Disc({ m, id, className = "" }) {
  const face = m.faceOf(m.people.get(id));
  return face ? <span className={`disc ${className}`} aria-hidden="true"><Pic file={face.file} /></span> : null;
}

export function Sure({ m, p }) {
  const s = m.status(p);
  return <span className={`sure ${s}`}>{t(CONFIDENCE[s].short)}</span>;
}
export const MaybeTag = () => <span className="tag-maybe">{t("Maybe")}</span>;

export function useSize(ref) {
  const [size, set] = useState([0, 0]);
  useLayoutEffect(() => {
    const el = ref.current, read = () => { const w = el.clientWidth, h = el.clientHeight; set((s) => (s[0] === w && s[1] === h ? s : [w, h])); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}
export const useMedia = (q) => {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q), f = () => set(mq.matches); f(); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return on;
};
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useSaved(key, start) {
  const [v, set] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) ?? start; } catch { return start; } });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private window */ } }, [key, v]);
  return [v, set];
}
