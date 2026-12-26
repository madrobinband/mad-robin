import { createClient } from "@supabase/supabase-js";
import { passwordMatches } from "../lib/events.mjs";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// One function serves both door-list endpoints, so a single rate limit covers
// every place the password can be tried. The password travels in the POST
// body, never the URL, so it stays out of logs.
export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  if (!passwordMatches(body?.password)) {
    await new Promise((r) => setTimeout(r, 1500));
    return json(401, { error: "Unauthorised" });
  }

  return new URL(req.url).pathname.replace(/\/$/, "") === "/api/door-checkin"
    ? checkin(body)
    : list(body);
};

async function list({ slug }) {
  if (typeof slug !== "string" || !slug) return json(400, { error: "slug is required" });

  let { data: orders, error } = await supabase
    .from("orders")
    .select("id, buyer_name, buyer_email, tickets, total_tickets, confirmed_at, checked_in")
    .eq("event_slug", slug)
    .eq("status", "confirmed")
    .order("buyer_name", { ascending: true });

  if (error) {
    // checked_in column may not exist until the migration runs
    ({ data: orders, error } = await supabase
      .from("orders")
      .select("id, buyer_name, buyer_email, tickets, total_tickets, confirmed_at")
      .eq("event_slug", slug)
      .eq("status", "confirmed")
      .order("buyer_name", { ascending: true }));
  }

  if (error) {
    console.error("door-list error:", error);
    return json(500, { error: "Failed to fetch orders" });
  }

  const totalTickets = orders.reduce((sum, o) => sum + o.total_tickets, 0);
  return json(200, { orders, totalTickets });
}

async function checkin({ slug, order_id, checked_in }) {
  if (typeof slug !== "string" || !slug || !order_id || !Number.isInteger(checked_in) || checked_in < 0 || checked_in > 100) {
    return json(400, { error: "Invalid request" });
  }

  const { data, error } = await supabase
    .from("orders")
    .update({ checked_in })
    .eq("id", order_id)
    .eq("event_slug", slug)
    .select("id");

  if (error) {
    console.error("door-checkin error:", error);
    return json(500, { error: "Failed to update check-in" });
  }
  if (!data?.length) return json(404, { error: "Order not found" });

  return json(200, { ok: true });
}

export const config = {
  path: ["/api/door-list", "/api/door-checkin"],
  // Each tick at the door is one request; 60 a minute covers a queue, while
  // capping password guesses (which also wait 1.5 s each).
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
