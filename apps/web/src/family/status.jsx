// What is known, what is only a guess, and what is being looked for right now.
import { Fragment, useState } from "react";
import { Icon } from "./bits.jsx";
import "./status.css";

const KINDS = [
  ["working", "Being worked on", "Someone is looking into these at the moment."],
  ["solved", "Recently solved", null],
  ["open", "Still open", "Things we looked for and have not found."],
];
const kindOf = (t) => (KINDS.some(([k]) => k === t.status) ? t.status : t.open === false ? "solved" : "open");

function Thread({ m, t, go }) {
  const kind = kindOf(t), who = go && m.people.get(t.about);
  return (
    <li className={`thread ${kind}`}>
      <p className="ask">{t.text}</p>
      {t.answer && <p>{t.answer}</p>}
      {t.tried && <p className="note"><b>{kind === "working" ? "Now:" : "Already tried:"}</b> {t.tried}</p>}
      {who && <button className="link" onClick={() => go.person(t.about)}>{who.name}</button>}
    </li>
  );
}
function Group({ m, list, go, most }) {
  const [all, setAll] = useState(false);
  return <><ul className="threads">{(all ? list : list.slice(0, most)).map((t) => <Thread key={t.about + t.text} m={m} t={t} go={go} />)}</ul>{!all && list.length > most && <button className="btn" onClick={() => setAll(true)}>Show all {list.length}</button>}</>;
}

// The search for one person, or for the whole family when `go` is given: then each line says who it is about.
export function Search({ m, list, go, most = 4 }) {
  return KINDS.map(([kind, title, says]) => {
    const l = list.filter((t) => kindOf(t) === kind);
    return l.length > 0 && <Fragment key={kind}><h3>{title}</h3>{go && says && <p>{says}{kind === "working" && m.data.threadsAsOf && ` Last updated ${m.data.threadsAsOf}.`}</p>}<Group m={m} list={l} go={go} most={most} /></Fragment>;
  });
}

const HOSTS = [["digitalarkivet.no", "Norwegian National Archives"], ["riksarkivet.se", "Swedish National Archives"], ["nb.no", "National Library of Norway"], ["sa.dk", "Danish National Archives"], ["ipn.gov.pl", "Institute of National Remembrance"]];
const nameOf = (u) => { try { const h = new URL(u).hostname.replace(/^www\./, ""); return HOSTS.find(([k]) => h === k || h.endsWith(`.${k}`))?.[1] ?? h; } catch { return "Source"; } };
export const Sources = ({ list }) => (list?.length ? <p className="source sources">{list.map((u, i) => <a key={u} className="out" href={u} target="_blank" rel="noreferrer">{nameOf(u)}{list.length > 1 && ` (${i + 1})`} <Icon name="out" size={15} /></a>)}</p> : null);

// What the lines in the tree mean.
export const Key = ({ fresh }) => (
  <p className="tree-key">
    <span><i />Confirmed or likely</span>
    <span><i className="maybe" />Maybe</span>
    {fresh && <span><i className="dot" />New</span>}
  </p>
);
