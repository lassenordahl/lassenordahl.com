import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource-variable/brygada-1918/wght.css";
import "./theme.css";
import "./family.css";
import { App, isRoute } from "./app.jsx";
import { load, open, watch } from "./vault.mjs";

function Lock({ onOpen }) {
  const input = useRef(null), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  useEffect(() => input.current.focus(), []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setNote("");
    try { onOpen(await open(input.current.value)); } catch (err) {
      setNote(err.name === "OperationError" ? "That password didn't work. Try again." : "The page couldn't load. Try again.");
      setBusy(false);
      input.current.select();
    }
  };
  return (
    <form className="lock" onSubmit={submit}>
      <h1>Family tree</h1>
      <label htmlFor="password">Password</label>
      <input id="password" ref={input} type="password" autoComplete="current-password" required />
      <button className="btn strong" disabled={busy}>{busy ? "Opening…" : "Open"}</button>
      <p role="status">{note}</p>
    </form>
  );
}

function Page() {
  const [data, setData] = useState(null), [locked, setLocked] = useState(false), [problem, setProblem] = useState("");
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    load(isRoute).then((d) => (d ? setData(d) : setLocked(true)), (e) => setProblem(e.message));
    // New research lands while Lasse looks: reload, unless he is reading a record or typing.
    watch(() => { if (!document.querySelector("dialog[open]") && !document.activeElement?.matches("input")) location.reload(); });
  }, []);
  if (data) return <App data={data} />;
  if (locked) return <Lock onOpen={setData} />;
  return <p className="opening" role="status">{problem || "Opening the family tree…"}</p>;
}
createRoot(document.getElementById("app")).render(<StrictMode><Page /></StrictMode>);
