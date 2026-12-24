// Bearer-token check shared by the display, trains, tools and asset routes.

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

/** False when the token isn't configured: a missing secret must never open a route. */
export async function hasToken(req: Request, expected: string | undefined): Promise<boolean> {
  if (!expected) return false;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!given) return false;
  // Hash first so the comparison is constant-time and length-independent.
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return (crypto.subtle as any).timingSafeEqual(a, b);
}

/**
 * Keep a slow or quota-limited read for a while, per Worker instance. KV lists (1,000 a day on the
 * free plan) and R2 lists (billed) sit behind public routes, so a loop on one URL would use them up.
 */
export function remember<T>(ms: number) {
  const kept = new Map<string, { until: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = kept.get(key);
      if (hit && hit.until > Date.now()) return hit.value;
      const value = load();
      if (kept.size >= 100) kept.clear();
      kept.set(key, { until: Date.now() + ms, value });
      value.catch(() => kept.delete(key));
      return value;
    },
    clear: () => kept.clear(),
  };
}
