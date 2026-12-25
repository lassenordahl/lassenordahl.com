import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource-variable/brygada-1918/wght.css";
import "./theme.css";
import "./family.css";
import { App, Language } from "./app.jsx";
import { lang, setLang, t } from "./lang.mjs";
import { takeLink } from "./link.mjs";
import { load, norwegian, open, watch } from "./vault.mjs";

const saved = { get: () => { try { return localStorage.getItem("family-lang"); } catch { return null; } }, set: (v) => { try { localStorage.setItem("family-lang", v); } catch { /* private window */ } } };
function speak(next, words) {
  setLang(next, words);
  document.documentElement.lang = next === "no" ? "nb" : "en";
  document.title = t("Nordahl family tree");
}

// First of all, take the password out of the address. Also when a link is pressed while the page is already open: this
// listens before the rest of the page does, so that nothing else sees it.
const start = takeLink();
let arrived = () => {};
addEventListener("hashchange", () => { const link = takeLink(); if (link.lang || link.key) arrived(link); });
if (start.lang) saved.set(start.lang);
speak(start.lang ?? saved.get());

function Lock({ onOpen, onLanguage, said }) {
  const input = useRef(null), [busy, setBusy] = useState(false), [note, setNote] = useState(said);
  useEffect(() => input.current.focus(), []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setNote("");
    try { await onOpen(await open(input.current.value)); } catch (err) {
      setNote(err.name === "OperationError" ? "That password didn't work. Try again." : "The page couldn't load. Try again.");
      setBusy(false);
      input.current.select();
    }
  };
  return (
    <form className="lock" onSubmit={submit}>
      <h1>{t("Nordahl family tree")}</h1>
      <label htmlFor="password">{t("Password")}</label>
      <input id="password" ref={input} type="password" autoComplete="current-password" required />
      <button className="btn strong" disabled={busy}>{busy ? t("Opening…") : t("Open")}</button>
      <p role="status">{note && t(note)}</p>
      <Language onChange={onLanguage} />
    </form>
  );
}

function Page() {
  const [data, setData] = useState(null), [locked, setLocked] = useState(null), [problem, setProblem] = useState(""), [language, setLanguage] = useState(lang);
  const begun = useRef(false), has = useRef(false);
  // The family's texts come before the page does, so that it never shows in two languages.
  const show = async (d) => { if (lang() === "no") speak("no", await norwegian()); has.current = true; setData(d); };
  const change = async (next) => { saved.set(next); speak(next, next === "no" && has.current ? await norwegian() : null); setLanguage(next); };
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const begin = (key) => load(key).then((d) => (d ? show(d) : setLocked({ said: key ? "The password in the link didn't work. Type it here." : "" })),
      (e) => setProblem(e.message === "offline" ? "The page couldn't load. Try again." : e.message));
    begin(start.key);
    arrived = async ({ lang: next, key }) => { if (next) await change(next); if (key && !has.current) { setLocked(null); begin(key); } };
    // New research lands while Lasse looks: reload, unless he is reading a record or typing.
    watch(() => { if (!document.querySelector("dialog[open]") && !document.activeElement?.matches("input")) location.reload(); });
  }, []);
  if (data) return <App data={data} language={language} onLanguage={change} />;
  if (locked) return <Lock onOpen={show} onLanguage={change} said={locked.said} />;
  return <p className="opening" role="status">{problem ? t(problem) : t("Opening the family tree…")}</p>;
}
createRoot(document.getElementById("app")).render(<StrictMode><Page /></StrictMode>);
