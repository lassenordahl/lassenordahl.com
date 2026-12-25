// The highlights themselves, and the card that says whose name is lit.
//
//   <Marks m list person lit scale onPick />   over a picture that fills its (positioned) parent
//     list    mentions(item)
//     person  whose name is emphasised in their colour; the others stay quiet
//     lit     or one mention, by its number in the list
//     onPick  makes the marks buttons (for the keyboard; touch goes through nearest(), as marks are small)
//   <MarkCard m mention onPerson />            what is written there, by whom, and the way to that person
import { Icon, MaybeTag } from "../bits.jsx";
import { t, tr } from "../lang.mjs";
import { first } from "../model.mjs";
import "./marks.css";

// A little larger than the name, by the same few pixels at any zoom.
const place = (b, k) => {
  const p = 3 / k, side = (n) => `calc(${n * 100}% - ${p}px)`, long = (n) => `calc(${n * 100}% + ${2 * p}px)`;
  return { left: side(b[0]), top: side(b[1]), width: long(b[2]), height: long(b[3]), "--k": k };
};

export function Marks({ m, list, person, lit = null, scale = 1, onPick }) {
  return list.map((x, i) => {
    const on = lit == null ? x.person === person : i === lit, look = `mark side-${m.sideOf(x.person)} ${on ? "lit" : ""} ${x.sure ? "" : "unsure"}`;
    return x.boxes.map((b, n) => {
      const style = place(b, scale);
      return onPick && n === 0
        ? <button key={`${i}.${n}`} type="button" className={look} style={style} aria-pressed={on} aria-label={t("{name}, written here", { name: m.people.get(x.person).name })} onClick={() => onPick(i)} />
        : <i key={`${i}.${n}`} className={look} style={style} />;
    });
  });
}

export function MarkCard({ m, mention, count, onPerson }) {
  const p = m.people.get(mention.person), role = mention.role === "head" ? t("head of the household") : mention.role !== "other" && tr(mention.role);
  return (
    <button type="button" className={`mark-card side-${m.sideOf(p.id)}`} onClick={() => onPerson(p.id)}>
      <span>
        <b>{p.name}</b>{!mention.sure && <MaybeTag />}
        <small>{[mention.text && t("Written “{text}”", { text: mention.text }), role && t("here as {role}", { role }), count].filter(Boolean).join(", ")}</small>
      </span>
      <em>{t("Go to {name}", { name: first(p) })}<Icon name="next" size={20} /></em>
    </button>
  );
}
