// Shared helpers for the Netlify functions. Event data is generated at build
// time by scripts/build-event-data.mjs from src/content/events/*.md.
import { timingSafeEqual, createHash } from "node:crypto";
import data from "./events-data.mjs";

const { events, builtAt } = data;
export const BUILT_AT = new Date(builtAt);

export function getEvent(slug) {
  return Object.hasOwn(events, slug) ? events[slug] : null;
}

export function allEvents() {
  return Object.entries(events).map(([slug, e]) => ({ slug, ...e }));
}

// Same rule as isEventPast() in src/lib/events.ts: an event is past once its
// whole calendar day (UTC) has gone, so tickets still sell on the day.
export function isEventPast(isoDate, now = new Date()) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Date.UTC(y, m - 1, d) < today;
}

// Escape text before putting it into an HTML email.
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Compare the door-list password without leaking timing information.
export function passwordMatches(given) {
  const expected = process.env.DOOR_LIST_PASSWORD;
  if (!expected || typeof given !== "string" || !given) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// How long an unpaid checkout holds its tickets.
export const HOLD_MINUTES = 20;

// Tickets still on sale. Unpaid holds count against capacity, but only up to
// a cap (a fifth of capacity, at least 8), so nobody can block sales by
// opening checkouts they never pay for. The trade-off: if more than that many
// genuine buyers are mid-payment at once, the event could oversell by a few;
// the organiser email flags it if that ever happens.
export async function ticketsRemaining(supabase, slug, capacity) {
  const since = new Date(Date.now() - HOLD_MINUTES * 60 * 1000).toISOString();
  const [confirmed, pending] = await Promise.all([
    supabase.from("orders").select("total_tickets").eq("event_slug", slug).eq("status", "confirmed"),
    supabase.from("orders").select("total_tickets").eq("event_slug", slug).eq("status", "pending").gte("created_at", since),
  ]);
  if (confirmed.error || pending.error) throw confirmed.error ?? pending.error;
  const sum = (rows) => (rows ?? []).reduce((s, o) => s + o.total_tickets, 0);
  const sold = sum(confirmed.data);
  const heldCap = Math.max(8, Math.floor(capacity / 5));
  const held = Math.min(sum(pending.data), heldCap);
  return { sold, remaining: capacity - sold - held };
}
