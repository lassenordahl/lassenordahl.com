// What the display and trains routes accept. Everything is capped: the Pico has little memory, and
// every train feed costs outside requests each time arrivals are refreshed.
import type { TrainsConfig } from "./trains";

const MAX_TEXT = 500;
const MAX_SEGMENTS = 50;
const MAX_FEEDS = 8;
const MAX_STOPS = 8;

type Segment = { kind: "bullet"; line: string; color?: [number, number, number] } | { kind: "text"; value: string };

function cleanSegment(s: any): Segment | null {
  if (s?.kind === "text" && typeof s.value === "string") return { kind: "text", value: s.value.slice(0, MAX_TEXT) };
  if (s?.kind !== "bullet" || typeof s.line !== "string") return null;
  const color = Array.isArray(s.color) && s.color.length === 3 && s.color.every((n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 255);
  return { kind: "bullet", line: s.line.slice(0, 16), ...(color ? { color: s.color } : {}) };
}

export function cleanDisplay(body: any): { mode: "text"; text: string; segments?: Segment[] } | null {
  if (!body || typeof body !== "object") return null;
  const text = typeof body.text === "string" ? body.text.slice(0, MAX_TEXT) : "";
  const segments = Array.isArray(body.segments) ? body.segments.slice(0, MAX_SEGMENTS).map(cleanSegment).filter(Boolean) : [];
  return { mode: "text", text, ...(segments.length ? { segments } : {}) };
}

export function cleanTrainsConfig(body: any): TrainsConfig | null {
  if (!body || !Array.isArray(body.feeds)) return null;
  return {
    address: typeof body.address === "string" ? body.address.slice(0, 200) : "",
    feeds: body.feeds
      .slice(0, MAX_FEEDS)
      .filter((f: any) => f && typeof f.line === "string" && Array.isArray(f.stopIds))
      .map((f: any) => ({
        line: f.line.toUpperCase().slice(0, 2),
        stopIds: f.stopIds
          .slice(0, MAX_STOPS)
          .filter((s: unknown) => typeof s === "string")
          .map((s: string) => s.toUpperCase().slice(0, 8)),
      }))
      .filter((f: any) => f.line.length > 0 && f.stopIds.length > 0),
  };
}
