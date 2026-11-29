import { GeminiSpendCapError, presentGeminiSpendCap, readEdgeFunctionError } from '@/shared/ai/geminiSpendCap';
import { supabase } from '@/shared/lib/supabaseClient';
import { loadPoseReferencesForCharacters } from '@/6-1-social-media-settings/lib/loadCharacterPoseReferences';
import type { BriefConceptDocument } from '@/6-1-dashboard/modal/briefConceptAssets';
import { locationFrameForContentType } from '@/6-1-dashboard/modal/briefConceptAssets';
import { loadLinkedIdeaStatement, readStoredCharacterVisual } from '@/thinking-lab/execution/generateCharacterVisual';
import {
  coveringMasterRow,
  isVeoPromptHeader,
  lookIsUgc,
  lookStylePromptBlock,
  readLook,
} from '@/6-1-dashboard/lib/seedanceVideo';
import { parseMarkdownTable } from '@/6-1-dashboard/utils/markdownTableUtils';
import { loadShotStillBundle } from '@/6-1-dashboard/lib/shotStillPhotoLoad';

export type BriefSceneGenerateT = (
  key: string,
  fallback?: string,
  options?: Record<string, string | number>,
) => string;

function base64ToFile(base64: string, mimeType: string, fileName: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType || 'image/png' });
}

type BriefFieldKind = 'visual' | 'vo' | 'timing' | 'tagging' | 'onScreenText' | 'other';

/** Classify a brief column by its header so the prompt can weight it correctly. */
function classifyBriefHeader(header: string): BriefFieldKind {
  const h = header.toLowerCase();
  if (/(scene\s*visual|visual|shot|scene|adegan|gambar|frame|composition|komposisi)/.test(h)) {
    return 'visual';
  }
  if (/(vo|voice[\s-]*over|voiceover|narasi|narration|dialog|dialogue|script|naskah)/.test(h)) {
    return 'vo';
  }
  if (/(timing|durasi|duration|time|waktu)/.test(h)) return 'timing';
  if (/(tag|hashtag)/.test(h)) return 'tagging';
  if (/(text\s*on\s*screen|on[\s-]*screen|caption|teks|subtitle|overlay|cta|title|judul|headline)/.test(h)) {
    return 'onScreenText';
  }
  return 'other';
}

/** Strip bracket markers like "[VISUAL: ...]" that are storyboard annotations, not content. */
function cleanBriefValue(value: string): string {
  return value
    .replace(/^\s*\[?\s*(scene\s*visual|visual|shot)\s*:\s*/i, '')
    .replace(/\]\s*$/, '')
    .trim();
}

type ClassifiedBriefFields = {
  visual: string[];
  vo: string[];
  onScreenText: string[];
  timing: string[];
  tagging: string[];
  other: string[];
};

function classifyBriefFields(
  headers: string[],
  row: string[],
  imageColumnIndex: number,
): ClassifiedBriefFields {
  const acc: ClassifiedBriefFields = {
    visual: [],
    vo: [],
    onScreenText: [],
    timing: [],
    tagging: [],
    other: [],
  };
  headers.forEach((header, colIdx) => {
    if (colIdx === imageColumnIndex) return;
    const raw = String(row[colIdx] ?? '').trim();
    if (!raw) return;
    const kind = classifyBriefHeader(header);
    const value = cleanBriefValue(raw);
    if (!value) return;
    if (kind === 'visual') acc.visual.push(value);
    else if (kind === 'vo') acc.vo.push(value);
    else if (kind === 'onScreenText') acc.onScreenText.push(value);
    else if (kind === 'timing') acc.timing.push(`${header}: ${value}`);
    else if (kind === 'tagging') acc.tagging.push(value);
    else acc.other.push(`${header}: ${value}`);
  });
  return acc;
}

export function hasBriefSceneTextContent(
  headers: string[],
  row: string[],
  imageColumnIndex: number,
): boolean {
  return headers.some((_, colIdx) => {
    if (colIdx === imageColumnIndex) return false;
    return String(row[colIdx] ?? '').trim().length > 0;
  });
}

export type StoryboardFilmContext = {
  title?: string;
  caption?: string;
  storyboard?: string;
  contentTypeName?: string;
  postAspect?: '4:5' | '1:1';
  concept?: BriefConceptDocument | null;
  organizationId?: string;
};

/** Look from Master Prompt in the brief — same source as Video Settings / Generate Video. */
export function lookFromStoryboardFilm(
  film?: StoryboardFilmContext | null,
  rowIndex = 0,
): string {
  const markdown = film?.storyboard?.trim() ?? '';
  if (!markdown) return '';
  const parsed = parseMarkdownTable(markdown);
  const table = parsed?.table;
  if (!table || table.length < 2) return '';
  const headers = table[0] ?? [];
  const body = table.slice(1);
  const anchor = coveringMasterRow(body, headers, Math.max(0, Math.min(rowIndex, body.length - 1)));
  const master = findCell(headers, body[anchor] ?? [], (header) => header === 'master prompt');
  return readLook(master);
}

function findCell(headers: string[], row: string[], match: (header: string) => boolean): string {
  const index = headers.findIndex((header) => match(header.toLowerCase()));
  return index >= 0 ? String(row[index] ?? '').trim() : '';
}

export function mentionedHandles(text: string): string[] {
  return [...new Set((text.match(/@[a-z0-9_]+/gi) ?? []).map((handle) => handle.toLowerCase()))];
}

export function applyVeoPrompt(headers: string[], row: string[], veoPrompt: string): string[] {
  const index = headers.findIndex((header) => isVeoPromptHeader(header));
  if (index < 0) return row.slice();
  const next = row.slice();
  next[index] = veoPrompt;
  return next;
}

export function storyboardShotAspect(context?: StoryboardFilmContext): '1:1' | '4:5' | '9:16' | '16:9' {
  const frame = locationFrameForContentType(context?.contentTypeName ?? '', context?.postAspect);
  if (frame) return frame;
  const shape = (context?.contentTypeName ?? '').trim().toLowerCase();
  if (shape === 'post' || shape === 'carousel') return '4:5';
  return '16:9';
}

export function buildStoryboardShotPrompt(input: {
  headers: string[];
  row: string[];
  imageColumnIndex: number;
  context?: StoryboardFilmContext;
  hasPortrait?: boolean;
  look?: string;
  rowIndex?: number;
}): string {
  const angle = findCell(input.headers, input.row, (header) => header === 'angle' || header.startsWith('angle'));
  const visualFunction = findCell(input.headers, input.row, (header) => header.includes('visual function'));
  const veo = findCell(input.headers, input.row, isVeoPromptHeader);
  const voice = findCell(input.headers, input.row, (header) => header.includes('voice') || header.includes('narasi'));
  const look = (input.look ?? lookFromStoryboardFilm(input.context, input.rowIndex ?? 0)).trim();
  const lookBlock = lookStylePromptBlock(look);
  const concept = input.context?.concept;
  const handles = mentionedHandles(veo);
  const characters = (concept?.characters ?? []).filter((item) => handles.includes(item.handle.toLowerCase()));
  const locations = (concept?.locations ?? []).filter((item) => handles.includes(item.handle.toLowerCase()));
  const properties = (concept?.properties ?? []).filter((item) => handles.includes(item.handle.toLowerCase()));
  const lines = [
    'Create ONE photographic storyboard frame for this exact shot.',
    'ONE FRAME ONLY: a single continuous photograph. No split screen, no stacked photos, no diptych, no collage.',
    'NO WRITING: the picture is the photograph only. Do not add a headline, banner, subtitle, caption, lower third, sticker, or any letters on the top or bottom.',
    lookBlock
      ? 'Follow LOOK first for camera, contrast, and lighting. Then follow the angle, the visual function, and the Veo prompt for subject and action.'
      : 'Follow the angle, the visual function, and the Veo prompt. They outrank every other note.',
    lookBlock,
    `ANGLE: ${angle || '(not set)'}`,
    `VISUAL FUNCTION: ${visualFunction || '(not set)'}`,
    `VEO PROMPT: ${veo || '(not set)'}`,
    voice ? `VOICE-OVER, mood only, never draw these words: ${voice}` : '',
    '',
    'STORY CONTEXT (meaning only — never draw this text):',
    input.context?.title ? `Title, do not render: ${input.context.title}` : '',
    input.context?.caption ? `Caption, do not render: ${input.context.caption}` : '',
    '',
    'CHARACTERS NAMED WITH @ IN THE VEO PROMPT:',
    characters.length > 0
      ? characters.map((item) => `${item.handle}: ${item.description || 'No description.'}`).join('\n')
      : '(none named)',
    input.hasPortrait
      ? 'A reference portrait is attached. The named character must be that exact person: same face, hair, age, and clothes. Do not cast someone else.'
      : 'No portrait is attached. Use the character description if one is named.',
    '',
    'LOCATIONS NAMED WITH @:',
    locations.length > 0
      ? locations.map((item) => `${item.handle}: ${item.description || 'No description.'}`).join('\n')
      : '(none named)',
    'PROPERTIES NAMED WITH @:',
    properties.length > 0
      ? properties.map((item) => `${item.handle}: ${item.description || 'No description.'}`).join('\n')
      : '(none named)',
    'Do not invent a different person for an @character token.',
    'The finished image has no text anywhere: no title bar, no caption block, no subtitles, no logos, no watermark, no border.',
  ];
  return lines.filter((line) => line !== '').join('\n');
}

export function buildBriefScenePrompt(
  headers: string[],
  row: string[],
  imageColumnIndex: number,
  options?: { hasCharacterReferences?: boolean },
): string {
  const fields = classifyBriefFields(headers, row, imageColumnIndex);
  const withRefs = Boolean(options?.hasCharacterReferences);

  const sections: string[] = [];

  if (fields.visual.length > 0) {
    sections.push(
      `PRIMARY VISUAL (draw exactly this scene):\n${fields.visual.join('\n')}`,
    );
  }
  if (fields.vo.length > 0) {
    sections.push(
      `NARRATION / VOICE-OVER (context and mood only — do NOT render this text in the image):\n${fields.vo.join('\n')}`,
    );
  }
  if (fields.onScreenText.length > 0) {
    sections.push(
      `STORY NOTES (meaning only — do NOT draw these words, captions, or banners):\n${fields.onScreenText.join('\n')}`,
    );
  }
  if (fields.other.length > 0) {
    sections.push(`SUPPORTING DETAILS:\n${fields.other.join('\n')}`);
  }
  if (fields.timing.length > 0) {
    sections.push(`PACING (do not render as text):\n${fields.timing.join('\n')}`);
  }
  if (fields.tagging.length > 0) {
    sections.push(
      `THEME TAGS (mood/topic hints only — do NOT render hashtags in the image):\n${fields.tagging.join(', ')}`,
    );
  }

  // When there is no explicit visual column, fall back to VO as the main driver.
  const hasExplicitVisual = fields.visual.length > 0;

  const intro = [
    'You are generating ONE realistic storyboard frame for a single scene of a marketing/social video.',
    hasExplicitVisual
      ? 'Build the image strictly from the PRIMARY VISUAL description below; use the other sections only as supporting context.'
      : 'There is no separate visual description, so infer the most fitting concrete scene from the NARRATION / VOICE-OVER and supporting details below.',
    withRefs
      ? 'Keep any people consistent with the attached character pose references.'
      : 'No reference photos are attached; invent suitable subjects that fit the scene.',
    'STRICT RULES: The image is a pure photograph. Do NOT render titles, captions, voice-over, hashtags, subtitles, banners, or labels anywhere in the frame, including the top and the bottom. No watermarks, no UI chrome, no decorative borders, no collage, no split screen — one single photographic frame.',
  ].join(' ');

  return [intro, sections.join('\n\n')].filter(Boolean).join('\n\n');
}

/**
 * Build a storyboard frame from scene text fields.
 * Character pose photos are optional — when present they improve likeness;
 * when absent, generation uses Timing / VO / Scene Visual / other columns only.
 */
export async function generateBriefSceneImageFile(params: {
  characterIds: string[];
  characterNamesById: Record<string, string>;
  headers: string[];
  row: string[];
  imageColumnIndex: number;
  t: BriefSceneGenerateT;
  film?: StoryboardFilmContext;
  veoPrompt?: string;
  refine?: boolean;
  planId?: string;
  rowIndex?: number;
  /** Replaces the still sentence when the image dialog edited it. Catalog photos stay attached. */
  stillText?: string;
}): Promise<{
  file: File;
  truncated: boolean;
  included: number;
  totalAvailable: number;
}> {
  const { characterIds, characterNamesById, headers, imageColumnIndex, t, film, veoPrompt, refine } = params;
  const row = veoPrompt != null ? applyVeoPrompt(headers, params.row, veoPrompt) : params.row;
  const ids = [...new Set(characterIds.filter(Boolean))];
  const hasSceneText = hasBriefSceneTextContent(headers, row, imageColumnIndex);

  let characterPoseReferences: Array<{
    characterId: string;
    poseKey: string;
    label: string;
    imageBase64: string;
    mimeType: string;
    isPrimary: boolean;
  }> = [];
  let included = 0;
  let totalAvailable = 0;
  let truncated = false;

  if (ids.length > 0) {
    const { refs, summary } = await loadPoseReferencesForCharacters(ids, { t });
    if (refs.length > 0) {
      characterPoseReferences = refs.map((ref) => {
        const name =
          characterNamesById[ref.characterId]?.trim() ||
          ref.characterId.slice(0, 8);
        return {
          ...ref,
          label: `${name} — ${ref.label}`,
        };
      });
      included = summary.reduce((n, s) => n + s.included, 0);
      totalAvailable = summary.reduce((n, s) => n + s.totalAvailable, 0);
      truncated = summary.some((s) => s.included < s.totalAvailable);
    }
  }

  if (!hasSceneText && characterPoseReferences.length === 0) {
    throw new Error(
      t(
        'briefDialog.layout.generateNeedsSceneDetails',
        'Add scene details (VO, Scene Visual, etc.) before generating.',
      ),
    );
  }

  const shotStill =
    film?.organizationId && params.planId && typeof params.rowIndex === "number"
      ? await loadShotStillBundle({
          organizationId: film.organizationId,
          planId: params.planId,
          rowIndex: params.rowIndex,
          stillText: params.stillText,
        })
      : null;

  const veo = findCell(headers, row, isVeoPromptHeader);
  const look = shotStill ? "" : lookFromStoryboardFilm(film, params.rowIndex ?? 0);
  const namedCharacters = (film?.concept?.characters ?? []).filter((item) =>
    mentionedHandles(veo).includes(item.handle.toLowerCase()),
  );
  const portrait = namedCharacters.find((item) => item.portraitPath);
  const portraitImage = portrait?.portraitPath ? await readStoredCharacterVisual(portrait.portraitPath) : null;
  let idea = '';
  if (film?.organizationId) {
    try {
      idea = await loadLinkedIdeaStatement(film.organizationId, film.title ?? '', namedCharacters[0]?.handle ?? '');
    } catch {
      idea = '';
    }
  }
  const shotPrompt = shotStill
    ? shotStill.prompt
    : buildStoryboardShotPrompt({
        headers,
        row,
        imageColumnIndex,
        hasPortrait: Boolean(portraitImage),
        look,
        rowIndex: params.rowIndex,
        context: { ...film, title: [film?.title, idea].filter(Boolean).join('\n') },
      });
  const refineGuide = shotStill
    ? 'Make this the strongest single photograph of that exact still. Do not change the food color, the place, the light, or the person.'
    : lookIsUgc(look)
      ? 'Make this the strongest single UGC phone photograph of that exact shot: iPhone 17 Pro Max capture, super high contrast, advertisement lighting, faithful to LOOK and the Veo prompt. Do not change the person, the place, or the action. Avoid cinematic soft light.'
      : 'Make this the strongest single photograph of that exact shot: sharp, natural, and faithful to the Veo prompt and the reference images. Do not change the person, the place, or the action.';
  const prompt = [
    shotPrompt,
    shotStill
      ? ''
      : buildBriefScenePrompt(headers, row, imageColumnIndex, {
          hasCharacterReferences: characterPoseReferences.length > 0 || Boolean(portraitImage),
        }),
    refine ? refineGuide : '',
  ].filter(Boolean).join('\n\n');

  const { data: refreshed } = await supabase.auth.refreshSession();
  const session =
    refreshed.session ?? (await supabase.auth.getSession()).data.session;
  if (!session?.access_token) {
    throw new Error(t('briefDialog.layout.generateAuthError', 'Please sign in again to generate.'));
  }

  const body: Record<string, unknown> = {
    prompt,
    aspectRatio: storyboardShotAspect(film),
    planId: params.planId,
    usageAction: refine ? 'refine_scene' : 'generate_scene',
    usageTarget: typeof params.rowIndex === 'number' ? `Baris ${params.rowIndex + 1}` : '',
  };
  const talentPhotoAttached = shotStill?.attachments.some((item) => item.caption.startsWith("Talent photo")) ?? false;
  if (shotStill) {
    body.catalogShotRefs = true;
    body.compositionReferences = shotStill.attachments.map((item) => ({
      imageBase64: item.imageBase64,
      mimeType: item.mimeType,
      caption: item.caption,
    }));
  }
  if (portraitImage && !talentPhotoAttached) {
    body.identitySheet = true;
    body.referenceImageBase64 = portraitImage.base64;
    body.referenceImageMimeType = portraitImage.mimeType;
    body.characterStructuredReferences = [
      {
        head: {
          imageBase64: portraitImage.base64,
          mimeType: portraitImage.mimeType,
          description: 'Copy this exact photographed person. Same face, hair, age, skin, and clothes.',
        },
      },
    ];
  }
  if (!shotStill && characterPoseReferences.length > 0) {
    body.characterPoseReferences = characterPoseReferences;
  }

  const { data, error } = await supabase.functions.invoke('generate-design-image', {
    body,
    headers: { Authorization: `Bearer ${session.access_token}` },
  });

  if (data?.error || error) {
    const message = await readEdgeFunctionError(data, error);
    if (presentGeminiSpendCap(message)) throw new GeminiSpendCapError(message);
    throw new Error(message || t('briefDialog.layout.generateFailed', 'Image generation failed.'));
  }

  const base64 = data?.imageBase64;
  const mimeType = (data?.mimeType as string | undefined) ?? 'image/png';
  if (!base64 || typeof base64 !== 'string') {
    throw new Error(t('briefDialog.layout.generateFailed', 'Image generation failed.'));
  }

  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
  const file = base64ToFile(base64, mimeType, `storyboard-scene-${Date.now()}.${ext}`);

  return {
    file,
    truncated,
    included,
    totalAvailable,
  };
}
