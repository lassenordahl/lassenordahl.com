// What is known, what is only a guess, and what is being looked for right now.
import { Fragment, useState } from "react";
import { Icon } from "./bits.jsx";
import { date, t, tr } from "./lang.mjs";
import "./status.css";

const KINDS = [
  ["working", "Being worked on", "Someone is looking into these at the moment."],
  ["solved", "Recently solved", null],
  ["open", "Still open", "Things we looked for and have not found."],
];
const kindOf = (x) => (KINDS.some(([k]) => k === x.status) ? x.status : x.open === false ? "solved" : "open");

function Thread({ m, x, go }) {
  const kind = kindOf(x), who = go && m.people.get(x.about);
  return (
    <li className={`thread ${kind}`}>
      <p className="ask">{tr(x.text)}</p>
      {x.answer && <p>{tr(x.answer)}</p>}
      {x.tried && <p className="note"><b>{kind === "working" ? t("Now:") : t("Already tried:")}</b> {tr(x.tried)}</p>}
      {who && <button className="link" onClick={() => go.person(x.about)}>{who.name}</button>}
    </li>
  );
}
function Group({ m, list, go, most }) {
  const [all, setAll] = useState(false);
  return <><ul className="threads">{(all ? list : list.slice(0, most)).map((x) => <Thread key={x.about + x.text} m={m} x={x} go={go} />)}</ul>{!all && list.length > most && <button className="btn" onClick={() => setAll(true)}>{t("Show all {n}", { n: list.length })}</button>}</>;
}

// The search for one person, or for the whole family when `go` is given: then each line says who it is about.
export function Search({ m, list, go, most = 4 }) {
  return KINDS.map(([kind, title, says]) => {
    const l = list.filter((x) => kindOf(x) === kind);
    return l.length > 0 && <Fragment key={kind}><h3>{t(title)}</h3>{go && says && <p>{t(says)}{kind === "working" && m.data.threadsAsOf && ` ${t("Last updated {date}.", { date: date(m.data.threadsAsOf) })}`}</p>}<Group m={m} list={l} go={go} most={most} /></Fragment>;
  });
}

const HOSTS = [["digitalarkivet.no", "Norwegian National Archives"], ["riksarkivet.se", "Swedish National Archives"], ["nb.no", "National Library of Norway"], ["sa.dk", "Danish National Archives"], ["ipn.gov.pl", "Institute of National Remembrance"]];
const nameOf = (u) => { try { const h = new URL(u).hostname.replace(/^www\./, ""); const known = HOSTS.find(([k]) => h === k || h.endsWith(`.${k}`)); return known ? t(known[1]) : h; } catch { return t("Source"); } };
export const Sources = ({ list }) => (list?.length ? <p className="source sources">{list.map((u, i) => <a key={u} className="out" href={u} target="_blank" rel="noreferrer">{nameOf(u)}{list.length > 1 && ` (${i + 1})`} <Icon name="out" size={15} /></a>)}</p> : null);

// What the lines in the tree mean.
export const Key = ({ fresh }) => (
  <p className="tree-key">
    <span><i />{t("Confirmed or likely")}</span>
    <span><i className="maybe" />{t("Maybe")}</span>
    {fresh && <span><i className="dot" />{t("New")}</span>}
  </p>
);
