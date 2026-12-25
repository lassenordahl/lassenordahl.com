// What an address can carry after its #, besides the person or place that is chosen:
//   #no&key=<password>             Norwegian, and open without typing
//   #no&person/<id>&key=<password> the same, at one person
//   #<password>                    an older kind of link
// The password is only ever after the #, which a browser does not send to any server. It has to be last, so that it may
// have any character in it. No page code here, so it can be tested.
const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export const isRoute = (hash) => /^(person|place|timeline|years|pictures|questions|tree|map|lives|wall|ask)?(\/|$)/.test(hash);

// { lang: "no" | "en" | null, key: password or null, route: what is left }
export function readLink(hash) {
  let rest = hash.replace(/^#/, ""), lang = null, key = null;
  const at = rest.search(/(^|&)key=/);
  if (at >= 0) { key = plain(rest.slice(rest.indexOf("key=", at) + 4)).trim() || null; rest = rest.slice(0, at); }
  const said = rest.match(/^(no|en)(?:&|$)/);
  if (said) { lang = said[1]; rest = rest.slice(said[0].length); }
  if (rest && !isRoute(plain(rest))) { key ??= plain(rest); rest = ""; }
  return { lang, key, route: rest };
}

// Reads the address and, if it had anything but a route in it, puts only the route back.
export function takeLink(loc = location, past = history) {
  const link = readLink(loc.hash);
  if (link.lang || link.key || /key=/.test(loc.hash)) past.replaceState(null, "", loc.pathname + loc.search + (link.route && `#${link.route}`));
  return link;
}
