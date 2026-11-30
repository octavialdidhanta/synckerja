import { useMemo } from 'react';
import { Megaphone } from 'lucide-react';
import { useCurrentOrg } from '@/shared/auth/hooks/useCurrentOrg';
import { useLeadCtwaAdsMap } from '@/5-3-dashboard/hooks/useLeadCtwaAdsMap';
import type { NewLead } from '@/shared/types/leads';

/** Blok "Dari iklan" di detail lead: nama iklan CTWA + link postingan. Tidak tampil kalau lead bukan dari iklan. */
export function LeadCtwaAdInfo({ lead, compact = false }: { lead: NewLead; compact?: boolean }) {
  const { organizationId } = useCurrentOrg();
  const leads = useMemo(() => [lead], [lead]);
  const { getCtwaAdForLead } = useLeadCtwaAdsMap(organizationId, leads);
  const ad = getCtwaAdForLead(lead);
  if (!ad) return null;

  return (
    <div
      className={
        compact
          ? 'rounded-md border border-emerald-200 bg-emerald-50/60 p-2 text-sm'
          : 'rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm'
      }
    >
      <div className="flex items-center gap-2 font-medium text-emerald-900">
        <Megaphone className="h-4 w-4 shrink-0" />
        Dari iklan WhatsApp
      </div>
      <p className="mt-1 break-words font-medium text-foreground">{ad.label}</p>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {ad.adId ? <span>Ad ID {ad.adId}</span> : null}
        {ad.capturedAt ? <span>Chat pertama {new Date(ad.capturedAt).toLocaleString()}</span> : null}
        {ad.sourceUrl ? (
          <a
            href={ad.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-700 hover:underline"
          >
            Lihat postingan iklan
          </a>
        ) : null}
      </div>
    </div>
  );
}
