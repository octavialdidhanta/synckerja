import { Megaphone } from 'lucide-react';
import type { LeadCtwaAd } from '@/5-3-dashboard/lib/leadCtwaAd';
import { isCtwaOutcomePending } from '@/5-3-dashboard/lib/leadCtwaAd';

/** Badge "Dari iklan: …" + penanda belum ditandai bayar/batal. */
export function CtwaAdBadge({
  ad,
  leadStatusName,
  size = 'sm',
}: {
  ad: LeadCtwaAd;
  leadStatusName?: string | null;
  size?: 'xs' | 'sm';
}) {
  const pending = isCtwaOutcomePending(leadStatusName);
  const text = size === 'xs' ? 'text-[10px]' : 'text-xs';
  const title = [ad.label, ad.adId ? `Ad ID ${ad.adId}` : null].filter(Boolean).join(' · ');
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <span
        className={`inline-flex min-w-0 items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 ${text} font-medium text-emerald-800`}
        title={title}
      >
        <Megaphone className="h-3 w-3 shrink-0" />
        <span className="truncate">Dari iklan: {ad.label}</span>
      </span>
      {pending ? (
        <span
          className={`shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 ${text} font-medium text-amber-800`}
          title="Chat dari iklan ini belum ditandai bayar (Converted) atau batal (Resolve)."
        >
          Belum ditandai
        </span>
      ) : null}
    </span>
  );
}
