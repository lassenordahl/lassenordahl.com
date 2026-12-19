// The ski picker and the feel panel on /tools/ski/.
//
// The panel is one slider per number in ../skier/ride/feel.mjs, live while
// you ski. What you change is kept in this browser (localStorage) and, when
// the tools token is unlocked, saved to the tool-state API as `ski`:
//   state  { v: 1, feel: { key: value, ... only what differs from default }, ski, savedAt }
//   moves  the log of every slider moved: { t, how: "lever", changes: { key: [from, to] } }
// so an agent can read where the feel ended up and how it got there
// (see /tools/AGENTS.md).
import { FEEL, FEEL_GROUPS, feelDefaults } from '../skier/ride/feel.mjs'
import { SKIS, SKI_IDS, DEFAULT_SKI } from '../skier/ride/skis.mjs'

// v2: the skier went back to 1x and every speed was re-paced, so numbers moved under v1 no longer mean the same.
const STORE = 'ski-feel-v2'
const VERSION = 2
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const words = key => key.replace(/([A-Z])/g, ' $1').replace(/ Deg$/, ' °').toLowerCase()
const fmt = (v, step) => Number(v).toFixed(Math.max(0, Math.min(4, -Math.floor(Math.log10(step)))))

export function mountFeel({ panel, picker, toggle, skier }) {
  const defaults = feelDefaults()
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') } catch {}
  const changed = { ...(saved.feel || {}) }
  let ski = SKIS[saved.ski] ? saved.ski : DEFAULT_SKI
  const remote = window.ToolState ? window.ToolState.open('ski') : null
  let moves = []
  let saveTimer = 0
  const rows = {}

  const current = () => ({ ...defaults, ...changed })
  function apply() {
    skier.setFeel(current())
    skier.setSki(ski)
  }
  function persist() {
    const value = { v: VERSION, feel: { ...changed }, ski, savedAt: Date.now() }
    try { localStorage.setItem(STORE, JSON.stringify(value)) } catch {}
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (!remote || !window.ToolState.hasToken()) return
      remote.put(value).catch(() => {})
      remote.moves.put({ items: moves.slice(-200) }).catch(() => {})
    }, 900)
  }
  function log(how, changes) {
    const last = moves[moves.length - 1]
    const [key] = Object.keys(changes)
    // One drag is one move: fold it into the last entry for the same lever.
    if (last && last.how === how && Date.now() - last.t < 1500 && Object.keys(last.changes).length === 1 && last.changes[key]) {
      last.changes[key][1] = changes[key][1]
      last.t = Date.now()
    } else moves.push({ t: Date.now(), how, changes })
  }

  function set(key, value, how = 'lever') {
    const from = current()[key]
    if (value === defaults[key]) delete changed[key]
    else changed[key] = value
    if (from !== value) log(how, { [key]: [from, value] })
    paintRow(key)
    apply()
    persist()
  }
  function paintRow(key) {
    const r = rows[key]
    if (!r) return
    const v = current()[key]
    r.input.value = v
    r.value.textContent = fmt(v, FEEL[key].step)
    r.row.classList.toggle('changed', key in changed)
  }

  // --- panel ---
  panel.textContent = ''
  const head = el('div', { className: 'feel-head' },
    el('strong', { textContent: 'Feel' }),
    el('button', { className: 'ld-chip', textContent: 'Reset all', onclick: () => {
      const was = { ...changed }
      for (const k of Object.keys(was)) delete changed[k]
      if (Object.keys(was).length) moves.push({ t: Date.now(), how: 'reset', changes: Object.fromEntries(Object.entries(was).map(([k, v]) => [k, [v, defaults[k]]])) })
      for (const k in rows) paintRow(k)
      apply()
      persist()
    } }),
    el('button', { className: 'ld-chip', textContent: 'Copy', title: 'Copy what differs from the defaults, as JSON', onclick: e => {
      navigator.clipboard?.writeText(JSON.stringify({ ski, feel: changed }, null, 2))
      e.target.textContent = 'Copied'
      setTimeout(() => { e.target.textContent = 'Copy' }, 1200)
    } }),
  )
  panel.append(head)
  for (const group of FEEL_GROUPS) {
    const box = el('details', { open: group === 'Speed' || group === 'Turn' }, el('summary', { textContent: group }))
    for (const [key, d] of Object.entries(FEEL)) {
      if (d.group !== group) continue
      const input = el('input', { type: 'range', min: d.min, max: d.max, step: d.step, value: current()[key] })
      const value = el('span', { className: 'feel-value' })
      const reset = el('button', { className: 'feel-reset', textContent: '↺', title: `Back to ${fmt(d.v, d.step)}`, onclick: () => set(key, d.v, 'reset') })
      const row = el('label', { className: 'feel-row', title: d.about }, el('span', { className: 'feel-name', textContent: words(key) }), value, reset, input,
        el('small', { textContent: d.about }))
      input.oninput = () => set(key, input.valueAsNumber)
      rows[key] = { row, input, value }
      box.append(row)
      paintRow(key)
    }
    panel.append(box)
  }
  const show = on => {
    panel.hidden = !on
    toggle.setAttribute('aria-pressed', on ? 'true' : 'false')
  }
  toggle.onclick = () => show(panel.hidden)
  show(false)

  // --- ski picker ---
  const card = el('div', { className: 'ski-card' })
  const chips = SKI_IDS.map((id, i) => el('button', { className: 'ld-chip', textContent: SKIS[id].name, title: `${SKIS[id].model} (${i + 1})`, onclick: () => pick(id) }))
  picker.append(el('div', { className: 'ski-chips' }, ...chips), card)
  function paintPicker() {
    const k = SKIS[ski]
    chips.forEach((c, i) => c.setAttribute('aria-pressed', SKI_IDS[i] === ski ? 'true' : 'false'))
    card.textContent = ''
    card.append(el('div', { className: 'ski-model', textContent: k.model }))
    for (const [name, n] of Object.entries(k.stats)) {
      card.append(el('div', { className: 'ski-stat' }, el('span', { textContent: name }), el('i', { style: `--n:${n / 10}` })))
    }
    card.append(el('div', { className: 'ski-blurb', textContent: k.blurb }))
  }
  function pick(id) {
    if (!SKIS[id] || id === ski) return
    moves.push({ t: Date.now(), how: 'preset:' + id, changes: { ski: [ski, id] } })
    ski = id
    paintPicker()
    apply()
    persist()
  }
  paintPicker()
  apply()

  // What was saved from another browser wins if it is newer.
  if (remote) {
    remote.get().then(value => {
      if (!value || value.v !== VERSION || !(value.savedAt > (saved.savedAt || 0))) return
      for (const k of Object.keys(changed)) delete changed[k]
      for (const [k, v] of Object.entries(value.feel || {})) if (FEEL[k] && Number.isFinite(v)) changed[k] = v
      if (SKIS[value.ski]) ski = value.ski
      for (const k in rows) paintRow(k)
      paintPicker()
      apply()
    }).catch(() => {})
    remote.moves.get().then(value => { if (value?.items) moves = [...value.items, ...moves] }).catch(() => {})
  }

  return { pick, toggle: () => show(panel.hidden), skiIds: SKI_IDS }
}
