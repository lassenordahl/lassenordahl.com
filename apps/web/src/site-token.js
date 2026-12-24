// Bearer tokens for the pages that change something. Kept in this browser only.
// The tools pages (static/tools/_sdk/tool-state.js) use the same key, so unlocking one unlocks both.
export const TOOLS_TOKEN = { key: "ld-tools-token", label: "Tools token (TOOLS_TOKEN)" };

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch {}
};

const send = (kind, url, init) => {
  const token = read(kind.key);
  return fetch(url, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
};

/** fetch() with the saved token. On a 401, asks for the token once and tries again. */
export async function fetchWithToken(kind, url, init = {}) {
  const res = await send(kind, url, init);
  if (res.status !== 401) return res;
  write(kind.key, null);
  const given = (window.prompt(kind.label) || "").trim();
  if (!given) return res;
  write(kind.key, given);
  const retry = await send(kind, url, init);
  if (retry.status === 401) write(kind.key, null);
  return retry;
}
