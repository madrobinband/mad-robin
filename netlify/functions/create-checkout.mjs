import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { getEvent, isEventPast, ticketsRemaining } from "../lib/events.mjs";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

async function handle(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON" }) };
  }

  const bad = (error) => ({ statusCode: 400, body: JSON.stringify({ error }) });
  const { event_slug, tickets: requested } = body ?? {};
  const buyer_name = typeof body?.buyer_name === "string" ? body.buyer_name.trim() : "";
  const buyer_email = typeof body?.buyer_email === "string" ? body.buyer_email.trim() : "";

  if (typeof event_slug !== "string" || !Array.isArray(requested) || !requested.length || !buyer_name || !buyer_email) {
    return bad("Missing required fields");
  }
  if (buyer_name.length > 100) return bad("Name is too long");
  if (buyer_email.length > 254 || !/^[^\s@<>,;:"()\[\]\\]+@[^\s@<>,;:"'()\[\]\\]+\.[^\s@<>,;:"'()\[\]\\]+$/.test(buyer_email)) {
    return bad("Please enter a valid email address");
  }

  // Event details and prices come from the site's own event files, never from
  // the browser, so a visitor can't change what they pay.
  const ev = getEvent(event_slug);
  if (!ev || !ev.ticketingEnabled || !ev.tiers.length) {
    return { statusCode: 404, body: JSON.stringify({ error: "Tickets aren't on sale for this event" }) };
  }
  if (isEventPast(ev.date)) {
    return { statusCode: 410, body: JSON.stringify({ error: "This event has already happened" }) };
  }

  const tickets = [];
  for (const item of requested) {
    const tier = ev.tiers.find((t) => t.name === item?.name);
    const quantity = item?.quantity;
    if (!tier || !Number.isInteger(quantity) || quantity < 0 || quantity > 8) {
      return bad("Invalid ticket selection");
    }
    if (tickets.some((t) => t.name === tier.name)) return bad("Invalid ticket selection");
    if (quantity > 0) tickets.push({ name: tier.name, quantity, price: tier.price });
  }

  const totalTickets = tickets.reduce((sum, t) => sum + t.quantity, 0);
  const totalAmount = tickets.reduce((sum, t) => sum + t.price * t.quantity, 0);
  const event_title = ev.title;
  const event_venue = ev.venue;

  if (totalTickets < 1 || totalTickets > 8) {
    return bad("Quantity must be between 1 and 8");
  }

  try {
    // Check availability
    const { data: inventory, error: invErr } = await supabase
      .from("event_inventory")
      .select("capacity")
      .eq("event_slug", event_slug)
      .single();

    if (invErr || !inventory) {
      return { statusCode: 404, body: JSON.stringify({ error: "Event not found" }) };
    }

    const { remaining } = await ticketsRemaining(supabase, event_slug, inventory.capacity);

    if (remaining < totalTickets) {
      return {
        statusCode: 409,
        body: JSON.stringify({ error: "Not enough tickets available", remaining: Math.max(0, remaining) }),
      };
    }

    // Create Stripe PaymentIntent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(totalAmount * 100),
      currency: "gbp",
      automatic_payment_methods: { enabled: true },
      metadata: { event_slug },
    });

    // Reserve tickets
    const { error: orderErr } = await supabase.from("orders").insert({
      event_slug,
      event_title,
      event_venue,
      stripe_payment_intent_id: paymentIntent.id,
      buyer_name,
      buyer_email,
      tickets,
      total_tickets: totalTickets,
      status: "pending",
    });

    if (orderErr) {
      await stripe.paymentIntents.cancel(paymentIntent.id);
      throw orderErr;
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientSecret: paymentIntent.client_secret }),
    };
  } catch (err) {
    console.error("create-checkout error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: "Internal server error" }) };
  }
}

export default async (req) => {
  const result = await handle({ httpMethod: req.method, body: await req.text() });
  return new Response(result.body, {
    status: result.statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(result.headers ?? {}) },
  });
};

export const config = {
  path: "/api/create-checkout",
  // Slows a script opening checkouts in bulk. Kept generous because behind
  // Cloudflare many buyers can share one address at a ticket launch; the
  // real defence against hoarding is the cap on unpaid holds.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
