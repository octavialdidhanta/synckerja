/**
 * CTWA closer (click-to-WhatsApp ads): a chat button that pops and pulses, an optional location label that rises
 * from below, and an optional brand name. Colours come from the Gaya baku teks line about the CTWA closer
 * (for example "Penutup iklan CTWA: tombol hijau WhatsApp #25D366 ..., nama brand krem #F7F3EA dengan garis tepi
 * maroon") and the brand colour line; without them neutral defaults are used, never another organization's colours.
 * Needs Agent 0.1.23+ (anim wa_button and rise).
 */
import { z } from "zod";
import type { CatalogTextBlocks } from "../../db/catalog";
import type { RenderSpecV1 } from "./renderSpec";
export { CTA_STYLE_KEYS, ctaStyles } from "./gayaStyles";

export const ctaWaInput = z
  .object({
    /** Words on the button. */
    button_text: z.string().trim().min(1).max(40).optional(),
    /** Location label under the button (for example where to enter). */
    location_text: z.string().trim().min(1).max(60).optional(),
    /** Brand name above the button. */
    brand_text: z.string().trim().min(1).max(40).optional(),
    /** Seconds on the final video; default: the last voice over row (or the last 3 s before the closer). */
    start: z.number().finite().min(0).max(3600).optional(),
    end: z.number().finite().min(0).max(3600).optional(),
  })
  .strict()
  .refine((c) => c.start === undefined || c.end === undefined || c.end > c.start, { message: "end must be after start" });

export type CtaWaInput = z.infer<typeof ctaWaInput>;

export const CTA_AGENT_VERSION = "0.1.23";

/** The closer texts, timed inside [start, end]. */
export function ctaTexts(cta: CtaWaInput, start: number, end: number): RenderSpecV1["texts"] {
  const out: RenderSpecV1["texts"] = [];
  if (cta.brand_text) out.push({ text: cta.brand_text, start, end, style: "cta_brand", anim: "pop" });
  out.push({ text: cta.button_text ?? "Chat WhatsApp", start: Math.min(end - 0.4, start + 0.15), end, style: "cta_wa", anim: "wa_button" });
  if (cta.location_text) out.push({ text: cta.location_text, start: Math.min(end - 0.4, start + 0.35), end, style: "cta_lokasi", anim: "rise" });
  return out;
}
