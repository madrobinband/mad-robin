import { allEvents, isEventPast, BUILT_AT } from "../lib/events.mjs";

// The site works out which events are upcoming when it is built. Once a gig
// has passed it would stay listed until someone next edits the site, so this
// runs daily and triggers a rebuild only when an event has passed since the
// last build. On every other day it does nothing.
//
// Needs a Netlify build hook URL in the BUILD_HOOK_URL environment variable.
export default async () => {
  const now = new Date();
  const newlyPast = allEvents().filter(
    (e) => isEventPast(e.date, now) && !isEventPast(e.date, BUILT_AT)
  );

  if (!newlyPast.length) {
    console.log("rebuild-when-needed: nothing has passed since the last build");
    return;
  }

  const hook = process.env.BUILD_HOOK_URL;
  if (!hook) {
    console.error("rebuild-when-needed: BUILD_HOOK_URL is not set");
    return;
  }

  const names = newlyPast.map((e) => e.slug).join(", ");
  const res = await fetch(`${hook}?trigger_title=${encodeURIComponent(`Archive past event: ${names}`)}`, {
    method: "POST",
  });
  console.log(`rebuild-when-needed: ${names} passed; build hook answered ${res.status}`);
};

// 04:00 UTC, after the event's day has ended (events archive by UTC day).
export const config = { schedule: "0 4 * * *" };
