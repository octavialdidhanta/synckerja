import { z } from "zod";
import type { McpAuthContext } from "../../authz/context";
import type { ContentBriefRecord, ContentBriefWrite } from "../../db/contentBriefs";
import { calendarDay } from "../inputs";

const shotField = z.string().max(500);
const shotSchema = z.object({
  timing: shotField.optional(),
  visual: shotField.optional(),
  vo: shotField.optional(),
  element: shotField.optional(),
  tagging: shotField.optional(),
}).strict();

const sequenceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  shots: z.array(shotSchema).min(1).max(30),
}).strict();

const assetSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(300).optional(),
}).strict();

export const createBriefInput = z.object({
  title: z.string().trim().min(1).max(200),
  post_date: calendarDay.optional(),
  content_type_id: z.string().uuid(),
  service_id: z.string().uuid().optional(),
  sub_service_id: z.string().uuid().optional(),
  feature_id: z.string().uuid().optional(),
  content_pillar_id: z.string().uuid().optional(),
  post_aspect: z.enum(["4:5", "1:1"]).optional(),
  voice_over: z.string().max(2000).optional(),
  characters: z.array(assetSchema).max(8).optional(),
  locations: z.array(assetSchema).max(8).optional(),
  properties: z.array(assetSchema).max(8).optional(),
  caption: z.string().max(2200).optional(),
  sequences: z.array(sequenceSchema).min(1).max(8),
}).strict();

/**
 * Gate 2: the shot list document saved with a new brief. The ContentID (external_id) is not known
 * yet, so it is never sent; the server gives it the new content plan's id.
 */
export const briefShotlistDocument = z
  .object({
    judul: z.string().max(300).optional(),
    shots: z
      .array(z.object({ id: z.string().trim().min(1).max(80) }).passthrough())
      .min(1)
      .max(60),
  })
  .passthrough()
  .refine((doc) => new Set(doc.shots.map((shot) => shot.id.trim())).size === doc.shots.length, {
    message: "shot ids must be unique",
  })
  .refine((doc) => !("job_id" in doc) && !("external_id" in doc), {
    message: "job_id and external_id are set by the server",
  })
  .refine((doc) => JSON.stringify(doc).length <= 150_000, { message: "shot list too long" });

/** Gate 2 always saves a pillar, so the Content Pillar Tracker can show which funnel stage is short. */
export const createBriefPreviewInput = createBriefInput.extend({
  content_pillar_id: z.string().uuid(),
  shotlist: briefShotlistDocument.optional(),
}).strict();

/** content.briefs.create: the confirm_token from content.briefs.create.preview, or (older path) the brief itself. */
export const createBriefToolInput = createBriefInput.partial().extend({
  confirm_token: z.string().min(1).max(200_000).optional(),
  /** When true with confirm_token, voice clips start after the save and the reply does not wait for them. */
  generate_voice: z.boolean().optional(),
}).strict();

/** A confirm_token save may also carry generate_voice. Any brief field beside the token is invalid_input. */
export function briefCreateConfirmRequest(
  data: { confirm_token?: string; generate_voice?: boolean },
): { confirmToken: string; generateVoice: boolean } | null {
  if (data.confirm_token === undefined) return null;
  const extra = Object.keys(data).filter((key) => key !== "confirm_token" && key !== "generate_voice");
  if (extra.length > 0) throw new Error("invalid_input");
  return { confirmToken: data.confirm_token, generateVoice: data.generate_voice === true };
}

export type CreateBriefInput = z.infer<typeof createBriefInput>;

/** A voice over the server built from the storyboard can be longer than the 2000 characters a client may send. */
const storedBriefInput = createBriefInput.extend({
  voice_over: z.string().max(20_000).optional(),
});

export type StoryboardLine = { vo: string; timing: string };

export function storyboardLines(
  sequences: Array<{ shots: Array<{ vo?: string; timing?: string }> }>,
): StoryboardLine[] {
  return sequences.flatMap((sequence) => sequence.shots.map((shot) => ({
    vo: shot.vo?.trim() ?? "",
    timing: shot.timing?.trim() ?? "",
  })));
}

export function joinedVoiceOver(lines: StoryboardLine[]): string {
  return lines.map((line) => line.vo).filter((vo) => vo.length > 0).join("\n");
}

export type ShotLineFilled = { id: string; vo?: string; timing?: string };

function missingText(value: unknown): boolean {
  return typeof value !== "string" || !value.trim();
}

function storyboardIndex(shot: Record<string, unknown>, fallback: number, count: number): number | null {
  if (typeof shot.row === "number" && Number.isInteger(shot.row)) {
    return shot.row >= 0 && shot.row < count ? shot.row : null;
  }
  return fallback >= 0 && fallback < count ? fallback : null;
}

/**
 * Copy the storyboard into an empty voice over and into shot lines that omit vo or timing.
 * Text the caller already sent stays. A shot with no matching row is left blank.
 */
export function fillBriefFromStoryboard<T extends {
  voice_over?: string;
  sequences: Array<{ shots: Array<{ vo?: string; timing?: string }> }>;
}>(input: T, shotlist: Record<string, unknown> | null): {
  input: T & { voice_over?: string };
  shotlist: Record<string, unknown> | null;
  voiceOverFilled: boolean;
  shotLinesFilled: ShotLineFilled[];
} {
  const lines = storyboardLines(input.sequences);
  const joined = joinedVoiceOver(lines);
  const voiceOverFilled = missingText(input.voice_over) && joined.length > 0;
  const nextInput = voiceOverFilled ? { ...input, voice_over: joined } : input;
  if (!shotlist || !Array.isArray(shotlist.shots)) {
    return { input: nextInput, shotlist, voiceOverFilled, shotLinesFilled: [] };
  }
  const shotLinesFilled: ShotLineFilled[] = [];
  const shots = (shotlist.shots as Record<string, unknown>[]).map((shot, index) => {
    const source = storyboardIndex(shot, index, lines.length);
    if (source == null) return shot;
    const line = lines[source]!;
    const next: Record<string, unknown> = { ...shot };
    const filled: ShotLineFilled = {
      id: typeof shot.id === "string" && shot.id.trim() ? shot.id.trim() : `#${index + 1}`,
    };
    if (missingText(shot.vo) && line.vo) {
      next.vo = line.vo;
      filled.vo = line.vo;
    }
    if (missingText(shot.timing) && line.timing) {
      next.timing = line.timing;
      filled.timing = line.timing;
    }
    if (filled.vo === undefined && filled.timing === undefined) return shot;
    shotLinesFilled.push(filled);
    return next;
  });
  return { input: nextInput, shotlist: { ...shotlist, shots }, voiceOverFilled, shotLinesFilled };
}

export function briefWriteFrom(data: CreateBriefInput): ContentBriefWrite {
  const blank = (value: string | undefined) => value ?? "";
  return {
    title: data.title,
    postDate: data.post_date ?? null,
    contentTypeId: data.content_type_id,
    serviceId: data.service_id ?? null,
    subServiceId: data.sub_service_id ?? null,
    featureId: data.feature_id ?? null,
    contentPillarId: data.content_pillar_id ?? null,
    postAspect: data.post_aspect ?? null,
    voiceOver: data.voice_over ?? null,
    characters: data.characters ?? [],
    locations: data.locations ?? [],
    properties: data.properties ?? [],
    caption: data.caption ?? null,
    sequences: data.sequences.map((sequence) => ({
      name: sequence.name,
      shots: sequence.shots.map((shot) => ({
        timing: blank(shot.timing),
        visual: blank(shot.visual),
        vo: blank(shot.vo),
        element: blank(shot.element),
        tagging: blank(shot.tagging),
      })),
    })),
  };
}

/** What the confirm_token carries: exactly what the user was shown. */
export type BriefCreatePayload = { input: CreateBriefInput; shotlist: Record<string, unknown> | null };

export function briefCreateFromConfirmation(payload: Record<string, unknown>): BriefCreatePayload {
  const input = storedBriefInput.safeParse(payload.input);
  if (!input.success) throw new Error("confirmation_invalid");
  if (payload.shotlist == null) return { input: input.data, shotlist: null };
  const shotlist = briefShotlistDocument.safeParse(payload.shotlist);
  if (!shotlist.success) throw new Error("confirmation_invalid");
  return { input: input.data, shotlist: shotlist.data as Record<string, unknown> };
}

export const BRIEF_CREATE_PREVIEW_NEXT_STEP =
  "Nothing is saved yet. Show the brief (storyboard table, voice over, caption), the shot list, and every "
  + "claim_check finding that is not terdaftar together in one message. Call content.briefs.create with this confirm_token and generate_voice true after the "
  + "user clearly says yes; that one call saves the new content plan, its brief, and its shot list, or nothing, and starts the voice over. "
  + "If the user changes anything, preview again. Do not also call content.briefs.voice.generate. "
  + "Ask the user to approve the brief in Office now: an unapproved "
  + "render waits on the laptop and goes up to the plan by itself once the brief is approved.";

export const BRIEF_CREATE_SAVED_NEXT_STEP =
  "Saved. Generate the voice over now with content.briefs.voice.generate (id, all_rows: true). "
  + "Ask the user to approve the brief in Office now: an unapproved render waits on the laptop and goes up to the plan by itself once the brief is approved.";

export const BRIEF_CREATE_VOICE_QUEUED_NEXT_STEP =
  "Saved. Voice over is generating (voice_status queued). Clips show up in content.briefs.voice.list. "
  + "Do not call content.briefs.voice.generate again for these rows. If a row has no clip, call content.briefs.voice.generate with all_rows true and only_missing true. "
  + "Ask the user to approve the brief in Office now: an unapproved render waits on the laptop and goes up to the plan by itself once the brief is approved.";

export const BRIEF_CREATE_VOICE_SKIPPED_NEXT_STEP =
  "Saved. No storyboard row has words to speak (voice_status skipped), so no voice clip was started. "
  + "Do not call content.briefs.voice.generate. "
  + "Ask the user to approve the brief in Office now: an unapproved render waits on the laptop and goes up to the plan by itself once the brief is approved.";

export function briefCreateSavedNextStep(voice: "queued" | "skipped" | null): string {
  if (voice === "queued") return BRIEF_CREATE_VOICE_QUEUED_NEXT_STEP;
  if (voice === "skipped") return BRIEF_CREATE_VOICE_SKIPPED_NEXT_STEP;
  return BRIEF_CREATE_SAVED_NEXT_STEP;
}

export function createBriefResult(
  ctx: McpAuthContext,
  input: ContentBriefWrite,
  create: (ctx: McpAuthContext, input: ContentBriefWrite) => Promise<ContentBriefRecord>,
): Promise<ContentBriefRecord> {
  return create(ctx, input);
}
