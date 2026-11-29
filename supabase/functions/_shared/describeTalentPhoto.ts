/** One angle phrase for a talent photo. The edge function calls Gemini; this file does not. */

export const TALENT_ANGLE_MAX = 200;

export function buildTalentAnglePrompt(): string {
  return [
    "Look at this photo of one person.",
    "Write one short phrase for the angle of the body in the frame, such as berdiri dari samping or duduk menghadap kamera.",
    "Do not describe hair, clothes, expression, the place, or the food.",
    "Write the phrase in Bahasa Indonesia.",
    `Use at most ${TALENT_ANGLE_MAX} characters.`,
    'Return JSON only: {"fields":{"angle":"phrase"}}.',
  ].join("\n");
}

/** Empty text is refused. A longer phrase is cut at the box limit. */
export function talentAnglePhrase(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, TALENT_ANGLE_MAX);
}
