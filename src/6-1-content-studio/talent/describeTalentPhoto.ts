import { supabase } from "@/shared/lib/supabaseClient";
import { presentGeminiSpendCap, readEdgeFunctionError } from "@/shared/ai/geminiSpendCap";

/** Ask Gemini for the angle of one talent photo. The caller saves it in the position box. */
export async function describeTalentPhoto(photoId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke("describe-talent-photo", { body: { photo_id: photoId } });
  const message = await readEdgeFunctionError(data, error);
  if (message) {
    presentGeminiSpendCap(message);
    if (message === "no_photo") throw new Error("Foto belum di-upload.");
    throw new Error(message);
  }
  const ref = data && typeof data === "object" && "ref" in data ? data.ref : "";
  if (typeof ref !== "string" || !ref.trim()) throw new Error("Gemini tidak mengembalikan sudut.");
  return ref.trim().slice(0, 200);
}
