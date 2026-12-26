import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

// Links typed into the CMS must be real web addresses: z.string().url() alone
// also accepts "javascript:" links, which would run code when clicked.
const webUrl = z.string().url().refine((u) => /^https?:\/\//i.test(u), "Must start with https://");
const siteOrWebPath = z.string().refine((u) => /^(\/(?!\/)|https:\/\/)/i.test(u), "Must be a /path on this site or an https:// link");

const events = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/events" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    venue: z.string(),
    address: z.string().optional(),
    mapLink: webUrl.optional(),
    description: z.string(),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    sheetMusicPdf: siteOrWebPath.optional(),
    ticketingEnabled: z.boolean().optional(),
    ticketUrl: webUrl.optional(),
    capacity: z.number().int().positive().optional(),
    tiers: z.array(z.object({ name: z.string(), price: z.number() })).optional(),
  }),
});

const testimonials = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/testimonials" }),
  schema: z.object({
    clientName: z.string(),
    eventType: z
      .enum(["Wedding", "Corporate", "Private Party", "Public Ceilidh", "Other"])
      .optional(),
    venue: z.string().optional(),
    rating: z.number().int().min(1).max(5).optional(),
    source: z.string().optional(),
    featured: z.boolean().default(false),
    sortOrder: z.number().default(0),
  }),
});

const gallery = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/gallery" }),
  schema: z.object({
    title: z.string(),
    alt: z.string().optional(),
    image: siteOrWebPath.optional(),
    video: siteOrWebPath.optional(),
    category: z.enum([
      "Weddings",
      "Barn Dances",
      "Private",
      "Public",
    ]),
    sortOrder: z.number().default(0),
  }),
});

const members = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/members" }),
  schema: z.object({
    name: z.string(),
    instrument: z.string(),
    photo: siteOrWebPath.optional(),
    sortOrder: z.number().default(0),
  }),
});

const faq = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/faq" }),
  schema: z.object({
    question: z.string(),
    sortOrder: z.number().default(0),
  }),
});

export const collections = {
  events,
  testimonials,
  gallery,
  members,
  faq,
};
