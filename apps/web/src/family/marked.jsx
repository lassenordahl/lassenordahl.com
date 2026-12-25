// The one place where a record or picture gets its highlights. The record crops (story.jsx) and the
// viewer (viewer.jsx) both draw through here; the workings are in ./marks/.
//
//   item    a document or photo: { file, size, title, box?, marks?: [{ person, box, text, role, sure }] }
//   person  the chosen person's id, or null
//   lit     one mention to emphasise instead, by number
//   scale   how far the viewer is zoomed in, so that lines can keep their width
//   hidden  no highlights at all
//   onPick  the marks can be chosen: called with the mention's number
//   children  the picture itself, filling the parent
//
// Without marks, the older `box` is drawn: the family's lines as one. Boxes are fractions of the picture.
import { useMemo } from "react";
import { mentions } from "./marks/marks.mjs";
import { Marks } from "./marks/marks.jsx";
export { cropOf, frameOf } from "./marks/marks.mjs";

export const useMentions = (m, item) => useMemo(() => mentions(item, (id) => m.people.has(id)), [m, item]);

export function Marked({ m, item, person, lit, scale = 1, hidden, onPick, children }) {
  const list = useMentions(m, item), b = item.box;
  return (
    <>
      {children}
      {hidden ? null : list.length ? <Marks m={m} list={list} person={person} lit={lit} scale={scale} onPick={onPick} />
        : b && <i className="found" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%`, borderWidth: scale > 1 ? 3 / scale : undefined }} />}
    </>
  );
}
