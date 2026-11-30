/**
 * Click-to-WhatsApp buyers on the Meta Ads tab rows of ads.performance.breakdown.
 *
 * The ad id Meta sends with a WhatsApp chat (whatsapp_conversations.ctwa_referral.source_id) is the
 * same id as an Ads tab row, so each ad row gets the chats, buyers, and revenue of the chats it brought.
 * Ad set rows are left alone: the chat only names the ad.
 */
import type { McpAuthContext } from "../../authz/context";
import type { InboxCtwaAdRow, InboxSummaryQuery } from "../inbox/inboxQuery";
import type { AdsBreakdown, AdsBreakdownAccount, AdsBreakdownItem } from "./performanceBreakdown";

export type ReadCtwaAds = (ctx: McpAuthContext, query: InboxSummaryQuery) => Promise<InboxCtwaAdRow[]>;

export type CtwaRowMetrics = {
  whatsapp_chats: number;
  buyers: number;
  purchases: number;
  revenue: number;
  cost_per_buyer: number | null;
  real_roas: number | null;
  chat_to_buyer_pct: number | null;
};

export type AdsBreakdownCtwaItem = AdsBreakdownItem & { ctwa?: CtwaRowMetrics | null };

export type AdsBreakdownWithCtwa = Omit<AdsBreakdown, "accounts"> & {
  accounts: (Omit<AdsBreakdownAccount, "rows"> & { rows: AdsBreakdownCtwaItem[] })[];
  ctwa: {
    status: "ok" | "unavailable" | "not_for_level";
    how_to_read: string;
    chats_without_listed_ad: number;
    readings: string[];
  };
};

/** Longest window the inbox attribution function accepts (93 days, end inclusive). */
const MAX_DAYS = 93;

const CTWA_HOW_TO_READ =
  "ctwa on each ad row counts WhatsApp chats that came in during the period from that ad (matched by Meta ad id), the CRM leads among them that bought (buyers: a Lead Conversion or Store Checkout sale from the chat time up to 30 days later, full refunds left out), those sales (purchases), and their revenue. cost_per_buyer is the row spend divided by buyers; real_roas is revenue divided by spend. These come from the Synckerja inbox and sales, not from Meta, so whatsapp_chats can be lower than Meta messaging conversations started, and a sale counts only when it was recorded against the lead in Synckerja. ctwa is null on a row with no chat from that ad. chats_without_listed_ad counts chats whose ad is not among the listed rows (paused, outside the top rows, or no ad id). Small counts are noisy; say so before calling a winner.";

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function spanDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}

export function ctwaMetrics(spend: number, ad: InboxCtwaAdRow): CtwaRowMetrics {
  return {
    whatsapp_chats: ad.chats,
    buyers: ad.buyers,
    purchases: ad.purchases,
    revenue: roundTo(ad.revenue, 2),
    cost_per_buyer: ad.buyers > 0 ? roundTo(spend / ad.buyers, 2) : null,
    real_roas: spend > 0 ? roundTo(ad.revenue / spend, 2) : null,
    chat_to_buyer_pct: ad.chats > 0 ? roundTo((ad.buyers / ad.chats) * 100, 1) : null,
  };
}

/** Pure merge of per-ad attribution into ad rows. */
export function mergeCtwaIntoBreakdown(
  breakdown: AdsBreakdown,
  ads: InboxCtwaAdRow[] | null,
): AdsBreakdownWithCtwa {
  if (breakdown.level !== "ad") {
    return {
      ...breakdown,
      ctwa: {
        status: "not_for_level",
        how_to_read: "WhatsApp buyers are matched by ad id, so they appear on level ad only.",
        chats_without_listed_ad: 0,
        readings: [],
      },
    };
  }
  if (!ads) {
    return {
      ...breakdown,
      ctwa: {
        status: "unavailable",
        how_to_read: "WhatsApp chat and buyer attribution is not available for this request.",
        chats_without_listed_ad: 0,
        readings: [],
      },
    };
  }

  const byAd = new Map<string, InboxCtwaAdRow>();
  for (const ad of ads) if (ad.ad_id) byAd.set(ad.ad_id, ad);
  const matched = new Set<string>();
  const readings: string[] = [];

  const accounts = breakdown.accounts.map((account) => {
    const rows: AdsBreakdownCtwaItem[] = account.rows.map((row) => {
      const ad = byAd.get(row.id);
      if (!ad) return { ...row, ctwa: null };
      matched.add(row.id);
      return { ...row, ctwa: ctwaMetrics(row.spend, ad) };
    });
    const who = account.label ?? account.account_id;
    const withBuyers = rows.filter((row) => row.ctwa && row.ctwa.buyers > 0);
    if (withBuyers.length > 0) {
      const cheapest = [...withBuyers].sort(
        (a, b) => (a.ctwa!.cost_per_buyer ?? Infinity) - (b.ctwa!.cost_per_buyer ?? Infinity),
      )[0];
      readings.push(
        `${who}: ${cheapest.name} has the lowest cost per WhatsApp buyer at ${cheapest.ctwa!.cost_per_buyer} ${account.currency ?? ""}`.trimEnd()
          + ` from ${cheapest.ctwa!.buyers} buyers out of ${cheapest.ctwa!.whatsapp_chats} chats.`,
      );
    } else if (rows.some((row) => row.ctwa)) {
      readings.push(`${who}: WhatsApp chats came in from ads, but no sale was recorded against those leads yet.`);
    }
    return { ...account, rows };
  });

  const chatsWithoutListedAd = ads
    .filter((ad) => !ad.ad_id || !matched.has(ad.ad_id))
    .reduce((sum, ad) => sum + ad.chats, 0);

  return {
    ...breakdown,
    accounts,
    ctwa: {
      status: "ok",
      how_to_read: CTWA_HOW_TO_READ,
      chats_without_listed_ad: chatsWithoutListedAd,
      readings,
    },
  };
}

/** Reads attribution for the breakdown period when the caller may read the inbox; never fails the breakdown. */
export async function attachCtwaToBreakdown(
  ctx: McpAuthContext,
  breakdown: AdsBreakdown,
  readAds: ReadCtwaAds | undefined,
): Promise<AdsBreakdownWithCtwa> {
  if (breakdown.level !== "ad") return mergeCtwaIntoBreakdown(breakdown, null);
  const { start, end } = breakdown.period;
  const allowed = readAds
    && ctx.scopes.includes("inbox:read")
    && spanDays(start, end) <= MAX_DAYS;
  if (!allowed) return mergeCtwaIntoBreakdown(breakdown, null);
  try {
    const ads = await readAds(ctx, { dateStart: start, dateEnd: end, channel: "whatsapp" });
    return mergeCtwaIntoBreakdown(breakdown, ads);
  } catch {
    return mergeCtwaIntoBreakdown(breakdown, null);
  }
}
