/** Info iklan Click-to-WhatsApp (CTWA) untuk satu lead, dari whatsapp_conversations.ctwa_referral. */
export type LeadCtwaAd = {
  adId: string | null;
  headline: string | null;
  sourceUrl: string | null;
  sourceType: string | null;
  capturedAt: string | null;
  /** Teks tampil: headline iklan, kalau kosong "Iklan …<6 digit akhir ID>". */
  label: string;
  /** Kunci filter per iklan (ad id, atau headline kalau ID kosong). */
  filterKey: string;
};

export type CtwaConversationRow = {
  ticket_id: string | null;
  ctwa_referral: unknown;
  ctwa_captured_at: string | null;
  created_at?: string | null;
};

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

export function normalizeLeadTicketId(ticketId: unknown): string {
  return String(ticketId ?? "").trim().toUpperCase();
}

export function parseCtwaReferral(row: CtwaConversationRow): LeadCtwaAd | null {
  const ref =
    row.ctwa_referral && typeof row.ctwa_referral === "object"
      ? (row.ctwa_referral as Record<string, unknown>)
      : null;
  if (!ref) return null;
  const adId = str(ref.source_id);
  const headline = str(ref.headline);
  if (!adId && !headline) return null;
  const label = headline ?? `Iklan …${adId!.slice(-6)}`;
  return {
    adId,
    headline,
    sourceUrl: str(ref.source_url),
    sourceType: str(ref.source_type),
    capturedAt: str(row.ctwa_captured_at) ?? str(row.created_at),
    label,
    filterKey: adId ?? `headline:${headline}`,
  };
}

/** Peta ticket_id → iklan. Kalau satu tiket punya beberapa chat, ambil chat iklan paling awal (first touch). */
export function buildLeadCtwaAdMap(rows: CtwaConversationRow[]): Map<string, LeadCtwaAd> {
  const out = new Map<string, LeadCtwaAd>();
  for (const row of rows) {
    const ticket = normalizeLeadTicketId(row.ticket_id);
    if (!ticket) continue;
    const ad = parseCtwaReferral(row);
    if (!ad) continue;
    const prev = out.get(ticket);
    if (!prev || (ad.capturedAt && prev.capturedAt && ad.capturedAt < prev.capturedAt)) {
      out.set(ticket, ad);
    }
  }
  return out;
}

/** Opsi filter kolom Iklan: satu per iklan, urut nama. */
export function buildCtwaAdFilterOptions(ads: Iterable<LeadCtwaAd>): Array<{ id: string; name: string }> {
  const seen = new Map<string, string>();
  for (const ad of ads) {
    if (!seen.has(ad.filterKey)) seen.set(ad.filterKey, ad.label);
  }
  return [...seen.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** Nilai filter khusus: semua lead yang datang dari iklan CTWA. */
export const CTWA_AD_FILTER_ANY = "__any_ctwa_ad__";
/** Nilai filter khusus: lead tanpa iklan CTWA. */
export const CTWA_AD_FILTER_NONE = "__no_ctwa_ad__";

export function matchesCtwaAdFilter(ad: LeadCtwaAd | null, filter: string): boolean {
  if (!filter || filter === "all") return true;
  if (filter === CTWA_AD_FILTER_ANY) return ad != null;
  if (filter === CTWA_AD_FILTER_NONE) return ad == null;
  return ad?.filterKey === filter;
}

/**
 * Chat dari iklan yang hasilnya belum ditandai: lead belum Converted dan belum Resolve/Closed/Lost.
 * Dipakai untuk penanda "belum ditandai bayar/batal" di livechat.
 */
export function isCtwaOutcomePending(leadStatusName: string | null | undefined): boolean {
  const n = String(leadStatusName ?? "").trim().toLowerCase();
  return !["converted", "closed", "resolve", "lost"].includes(n);
}

/** Ganti label dengan nama iklan asli dari Meta (Ads Manager) kalau ada; headline jadi cadangan. */
export function withMetaAdName(ad: LeadCtwaAd, names: ReadonlyMap<string, string>): LeadCtwaAd {
  const name = ad.adId ? names.get(ad.adId)?.trim() : undefined;
  return name ? { ...ad, label: name } : ad;
}
