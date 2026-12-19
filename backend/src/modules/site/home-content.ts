import { z } from 'zod';

/**
 * The editable content of the public home page (ADR-0027). Validated on every save, so whatever is
 * stored is already safe to hand to the public page. `null` in the database means "use the built-in
 * default", which lives in the web app.
 *
 * Images are the one thing visitors' browsers load from another site, so they are restricted twice:
 * here (only https URLs on a short host list) and by the web app's Content-Security-Policy
 * (`img-src`, frontend/src/lib/csp.ts). A test keeps the two lists identical.
 */
export const IMAGE_HOSTS = ['images.unsplash.com', 'images.pexels.com'] as const;

// Matched as text, not parsed with `new URL`: the backend never fetches these links (the visitor's
// browser does), and src/outbound-safety.test.ts keeps URL parsing out of anything a request can
// reach. The host must follow "https://" directly, so user-info ("https://x@host"), ports, look-alike
// hosts ("host.evil.test") and backslash tricks do not match; the rest is printable ASCII only.
const hostPattern = IMAGE_HOSTS.map((host) => host.replace(/\./g, '\\.')).join('|');
const allowedImage = new RegExp(`^https://(?:${hostPattern})(?:[/?#][\\u0021-\\u007e]*)?$`);

/**
 * Images shipped with the web app and served from its own origin (ADR-0039, ADR-0057). They are accepted by
 * exact match only, so no other local path can be stored. The web app keeps the same list and a
 * test there compares the two.
 */
export const BUILTIN_IMAGES = [
  '/images/gallery/warehouse-960.jpg',
  '/images/gallery/port-960.jpg',
  '/images/gallery/delivery-960.jpg',
  '/images/gallery/tracking-960.jpg',
  '/images/ai/hero-robot-960.jpg',
  '/images/ai/datacenter-960.jpg',
  '/images/ai/neural-network-960.jpg',
  '/images/ai/hologram-dashboard-960.jpg',
  '/images/ai/security-960.jpg',
  '/images/ai/cloud-960.jpg',
  '/images/ai/automation-960.jpg',
  '/images/ai/control-room-960.jpg',
] as const;

/** An image uploaded from the dashboard (ADR-0060): the 960 copy, on this site's own `/api/v1/media/`. */
export const uploadedImage = /^\/api\/v1\/media\/[0-9a-f]{32}-[1-9]\d{0,3}x[1-9]\d{0,4}-960\.webp$/;

export function isAllowedImageUrl(value: string): boolean {
  return (
    (BUILTIN_IMAGES as readonly string[]).includes(value) || allowedImage.test(value) || uploadedImage.test(value)
  );
}

// No control characters (including line breaks): every field here is one line of display text.
export const hasNoControl = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
};
export const line = (max: number) => z.string().trim().min(1).max(max).refine(hasNoControl, 'No control characters');
const imageUrl = z
  .string()
  .max(500)
  .refine(isAllowedImageUrl, 'The image must be an https link on an allowed image host, a built-in image or an uploaded one');

const image = z.strictObject({ url: imageUrl, alt: line(150) });
const galleryItem = z.strictObject({ url: imageUrl, alt: line(150), caption: line(100) });
const step = z.strictObject({ title: line(60), text: line(200) });

export const pointIcons = ['building', 'shield', 'box', 'layers', 'repeat'] as const;
const point = z.strictObject({ icon: z.enum(pointIcons), title: line(60), text: line(200) });

// A heading and one sentence on the home page (ADR-0057) beside a drawing, with an optional link to an
// existing public page. The link is a name from a fixed list, never an address. The image is optional:
// without it the web app draws its own built-in panel for that link; content saved with an image keeps it.
export const splitLinks = ['none', 'plans', 'trial', 'systems', 'world'] as const;
const split = z.strictObject({ image: image.optional(), title: line(60), text: line(200), link: z.enum(splitLinks) });

const images = z.array(image).max(3);
const splits = z.array(split).max(3);
const gallery = z.array(galleryItem).max(4);
const steps = z.array(step).min(1).max(6);
const points = z.array(point).min(1).max(6);

export const homeContentSchema = z.strictObject({
  hero: z.strictObject({
    title: line(120),
    lead: line(400),
    primaryLabel: line(40),
    secondaryLabel: line(40),
    // The hero picture (ADR-0057). Optional so that content saved before it existed, and clients that
    // do not send it, stay valid: the web app shows its built-in hero picture when it is missing.
    image: image.optional(),
  }),
  // The 3D stage next to the hero text: on/off, and up to three photos on its cards.
  scene: z.strictObject({ enabled: z.boolean(), images }),
  steps: z.strictObject({ title: line(80), items: steps }),
  points: z.strictObject({ title: line(80), items: points }),
  // Optional for the same reason as `hero.image`: missing means the web app's built-in sections.
  splits: z.strictObject({ items: splits }).optional(),
  gallery: z.strictObject({ title: line(80), items: gallery }),
  final: z.strictObject({ title: line(80), button: line(40) }),
});

export type HomeContent = z.infer<typeof homeContentSchema>;
