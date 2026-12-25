// English and Norwegian. The data and everything worked out from it stay in English; only what is shown goes through
// here: t() for the page's own words (norsk.mjs), tr() for words from the data (data/nb.json, a flat list of English to
// Norwegian), date() for dates and placeText() for the names of places. What has no translation is shown in English.
import { NORSK } from "./norsk.mjs";

let now = "en", texts = {};
export const lang = () => now;
export function setLang(next, words) { now = next === "no" ? "no" : "en"; if (words) texts = words; }

// "Show all {n}" with { n: 12 }. What follows a "|" only tells two uses of the same English word apart.
export function t(key, vars = {}) {
  const s = (now === "no" && NORSK[key]) || key.split("|")[0];
  return s.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);
}
const found = (s) => (now === "no" && typeof s === "string" && Object.hasOwn(texts, s) && texts[s]) || null;
export const tr = (s) => found(s) ?? s;

const MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
const EN = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const month = (s) => MONTHS["jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(s.slice(0, 3).toLowerCase())];
const RANGE = new RegExp(`\\b${EN}[-–]${EN}\\b`, "g"), DAY = new RegExp(`\\b(\\d{1,2}) ${EN}\\b`, "g"), MONTH = new RegExp(`\\b${EN}(?= \\d{4})`, "g");
const months = (s) => s.replace(RANGE, (_, a, b) => `${month(a)}–${month(b)}`).replace(DAY, (_, d, x) => `${d}. ${month(x)}`).replace(MONTH, (_, x) => month(x));

// "about 9 Apr 1884" is "omkring 9. april 1884".
export function date(s) {
  if (now === "en" || s == null || s === "") return s;
  return found(s) ?? months(String(s))
    .replace(/\bdate unknown\b/i, "dato ukjent").replace(/\bbetween (.+?) and /i, "mellom $1 og ")
    .replace(/\babout |\bc\. ?/gi, "omkring ").replace(/\bbefore /gi, "før ").replace(/\bafter /gi, "etter ")
    .replace(/\bearly /gi, "tidlig i ").replace(/\blate /gi, "sent i ").replace(/\bmid-/gi, "midt i ")
    .replace(/(\d{4}s?) onwards/g, "fra $1 og utover").replace(/(\d{4})s\b/g, "$1-årene")
    .replace(/ to /g, " til ").replace(/ and /g, " og ").replace(/ or /g, " eller ").replace(/-årene (og|eller) (?=\d{4}-årene)/g, "- $1 ");
}
// With "c. 1870" for "about 1870", where there is little room.
export const shorter = (s) => s.replace(/\b(about|omkring) /gi, now === "no" ? "ca. " : "c. ");

const LANDS = { Norway: "Norge", Denmark: "Danmark", Sweden: "Sverige", Poland: "Polen", Germany: "Tyskland", Ireland: "Irland", Iceland: "Island", "United States": "USA", Brittany: "Bretagne", Mazovia: "Masovia" };
const TOWNS = { Warsaw: "Warszawa", Copenhagen: "København", Gothenburg: "Göteborg", "the Swedish border": "svenskegrensen", "Trondheim Fjord": "Trondheimsfjorden" };
// The names of places have a few English words in them: "Fåberg, by Lillehammer" is "Fåberg, ved Lillehammer".
export function placeText(name) {
  if (now === "en" || !name) return name;
  // A town can be called Norway, so a country is only a country at the end.
  const one = (s, last) => (last && LANDS[s]) || TOWNS[s] || s.replace(/^(?:by|near) (.+)/, (_, x) => `ved ${one(x, true)}`).replace(/^Off /, "Utenfor ").replace(/^South of (.+)/, (_, x) => `Sør for ${one(x, true)}`)
    .replace(/\bfarm\b/g, "gård").replace(/\bfortress\b/g, "festning").replace(/\band church\b/g, "og kirke");
  return found(name) ?? name.split(", ").map((s, i, l) => one(s, i === l.length - 1)).join(", ");
}

// Some names say which of two it is: "the elder", "(born about 1787)", "of Kulstad".
export const nameText = (name) => (now === "en" ? name : found(name) ?? name.replace(/\bborn about\b/, "født omkring").replace(/\bborn\b/, "født").replace(/ the elder\b/, " den eldre").replace(/ the younger\b/, " den yngre").replace(/ of (?=\p{Lu})/gu, " fra ").replace(/ or /, " eller "));

// Where something comes from: an archive, a newspaper with its date, a census.
const ORIGINS = [
  [/(Norwegian )?National Archives( of Norway)?/g, "Nasjonalarkivet"], [/National Library( of Norway)?/g, "Nasjonalbiblioteket"], [/Institute of National Remembrance/g, "Instituttet for nasjonalt minne"],
  [/\b(\d{4}) census\b/g, "folketellingen $1"], [/\bcensus\b/g, "folketelling"], [/\bChurch books?\b/g, "Kirkebok"], [/\bdeath notice\b/g, "dødsannonse"], [/\bPolish Wikipedia\b/g, "Polsk Wikipedia"], [/\bNorwegian Wikipedia\b/g, "Norsk Wikipedia"],
  [/\bemigration protocol\b/g, "emigrantprotokoll"], [/\btranscribed online\b/g, "avskrift på nettet"], [/\bsee also\b/g, "se også"],
];
export function origin(s) {
  if (now === "en" || !s) return s;
  return found(s) ?? ORIGINS.reduce((x, [from, to]) => x.replace(from, to), months(s)).replace(/^f(?=olketelling)/, "F");
}

// The words for relatives. `sex` is 1 for a man, -1 for a woman, 0 when nobody knows. In what `relation` takes, n is
// how many generations the one they share is above the start, and k how many above the relative. The number in
// "5 × great-grandfather" is counted in one place for each language, so the heads of the columns in the tree and the
// words about a person always say the same.
const by = (sex, m, f, either) => (sex > 0 ? m : sex < 0 ? f : either);
const times = (n, word) => (n < 2 ? word : `${n} × ${word}`);
const far = (n, base) => (n === 2 ? base : times(n - 2, `great-${base}`));
const ENGLISH = {
  whose: (name) => (/s$/i.test(name) ? `${name}'` : `${name}'s`),
  side: (whose) => `${whose} side`,
  relation(whose, { n, k, sex }) {
    const say = () => {
      if (!k) return n === 1 ? by(sex, "father", "mother", "parent") : far(n, by(sex, "grandfather", "grandmother", "grandparent"));
      if (!n) return k === 1 ? by(sex, "son", "daughter", "child") : far(k, by(sex, "grandson", "granddaughter", "grandchild"));
      if (n === 1 && k === 1) return by(sex, "brother", "sister", "brother or sister");
      if (k === 1) return n === 2 ? by(sex, "uncle", "aunt", "uncle or aunt") : times(n - 2, `great-${by(sex, "uncle", "aunt", "uncle or aunt")}`);
      if (n === 1) return k === 2 ? by(sex, "nephew", "niece", "nephew or niece") : times(k - 2, `great-${by(sex, "nephew", "niece", "nephew or niece")}`);
      const d = Math.min(n, k) - 1, off = Math.abs(n - k);
      return `${["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"][d] ?? `${d}th`} cousin${off ? ` ${["", "once", "twice"][off] ?? `${off} times`} removed` : ""}`;
    };
    return `${whose} ${say()}`;
  },
  generation: (n) => ["", "Parents", "Grandparents", "Great-grandparents"][n] ?? `${n - 2} × great-grandp.`,
};
// Oldefar, tippoldefar, and "2 × tippoldefar" for what is also written tipptippoldefar.
const olde = (n, base) => (n === 3 ? `olde${base}` : times(n - 3, `tippolde${base}`));
const elder = (n, sex, between) => (n === 1 ? by(sex, "far", "mor", "forelder") : n === 2 ? (between && sex ? `${by(between, "far", "mor")}${by(sex, "far", "mor")}` : by(sex, "bestefar", "bestemor", "besteforelder")) : olde(n, by(sex, "far", "mor", "forelder")));
const younger = (k, sex) => (k === 1 ? by(sex, "sønn", "datter", "barn") : k === 2 ? "barnebarn" : olde(k, "barn"));
const NORWEGIAN = {
  whose: (name) => (/[sxz]$/i.test(name) ? `${name}'` : `${name}s`),
  side: (whose) => `${whose} slekt`,
  // `up` is the sex of each on the way up to the one they share, from the start: up[1] is the father or mother.
  relation(whose, { n, k, sex, up }) {
    const own = (i) => `${whose} ${elder(i, up[i], up[i - 1])}`;
    if (!k) return `${whose} ${elder(n, sex, up[n - 1])}`;
    if (!n) return `${whose} ${younger(k, sex)}`;
    if (n === 1 && k === 1) return `${whose} ${by(sex, "bror", "søster", "bror eller søster")}`;
    if (k === 1) return n === 2 ? `${whose} ${by(sex, "onkel", "tante", "onkel eller tante")}` : n === 3 ? `${whose} ${by(sex, "grandonkel", "grandtante", "grandonkel eller grandtante")}` : `${by(sex, "bror", "søster", "bror eller søster")} til ${own(n - 1)}`;
    if (n === 1) return k === 2 ? `${whose} ${by(sex, "nevø", "niese", "nevø eller niese")}` : `${younger(k - 1, sex)} av ${whose} bror eller søster`;
    const d = Math.min(n, k) - 1, cousin = (s) => ["", by(s, "fetter", "kusine", "fetter eller kusine"), "tremenning", "firmenning", "femmenning", "seksmenning", "sjumenning", "åttemenning", "nimenning", "timenning"][d] ?? `${d + 1}-menning`;
    return n === k ? `${whose} ${cousin(sex)}` : n > k ? `${cousin(sex)} til ${own(n - k)}` : `${younger(k - n, sex)} av ${whose} ${cousin(0)}`;
  },
  generation: (n) => ["", "Foreldre", "Besteforeldre"][n] ?? olde(n, "foreldre").replace(/^o/, "O").replace(/^t/, "T"),
};
export const kinWords = () => (now === "no" ? NORWEGIAN : ENGLISH);
export const whose = (name) => kinWords().whose(name);
