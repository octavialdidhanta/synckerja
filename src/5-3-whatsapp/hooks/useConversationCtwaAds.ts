import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import {
  buildCtwaAdFilterOptions,
  parseCtwaReferral,
  type LeadCtwaAd,
  withMetaAdName,
} from '@/5-3-dashboard/lib/leadCtwaAd';
import { useMetaAdNames } from '@/5-3-dashboard/hooks/useMetaAdNames';

const ID_CHUNK = 200;
const EMPTY_MAP = new Map<string, LeadCtwaAd>();

type ConvLike = { id: string; source?: string | null };

/**
 * Iklan CTWA asal tiap chat WhatsApp (whatsapp_conversations.ctwa_referral).
 * Query terpisah dari RPC daftar chat supaya RPC lama tidak diubah. Gagal → tanpa badge.
 */
export function useConversationCtwaAds(organizationId: string | null | undefined, conversations: ConvLike[]) {
  const ids = useMemo(
    () =>
      [...new Set(conversations.filter((c) => (c.source ?? 'whatsapp') === 'whatsapp').map((c) => String(c.id)))].sort(),
    [conversations],
  );

  const { data: rawById = EMPTY_MAP } = useQuery({
    queryKey: ['livechat-ctwa-ads', organizationId, ids],
    queryFn: async () => {
      const out = new Map<string, LeadCtwaAd>();
      if (!organizationId || ids.length === 0) return out;
      for (let i = 0; i < ids.length; i += ID_CHUNK) {
        const chunk = ids.slice(i, i + ID_CHUNK);
        const { data, error } = await supabase
          .from('whatsapp_conversations')
          .select('id, ticket_id, ctwa_referral, ctwa_captured_at, created_at')
          .eq('organization_id', organizationId)
          .in('id', chunk)
          .not('ctwa_referral', 'is', null);
        if (error) {
          console.warn('[useConversationCtwaAds] query failed', error.message);
          return out;
        }
        for (const row of data ?? []) {
          const ad = parseCtwaReferral(row);
          if (ad) out.set(String(row.id), ad);
        }
      }
      return out;
    },
    enabled: Boolean(organizationId) && ids.length > 0,
    staleTime: 60_000,
  });

  const adIds = useMemo(() => [...rawById.values()].map((a) => a.adId), [rawById]);
  const adNames = useMetaAdNames(organizationId, adIds);
  const byId = useMemo(() => {
    if (adNames.size === 0) return rawById;
    const m = new Map<string, LeadCtwaAd>();
    for (const [k, ad] of rawById) m.set(k, withMetaAdName(ad, adNames));
    return m;
  }, [rawById, adNames]);

  const getCtwaAd = useCallback((conv: ConvLike): LeadCtwaAd | null => byId.get(String(conv.id)) ?? null, [byId]);
  const ctwaAdFilterOptions = useMemo(() => buildCtwaAdFilterOptions(byId.values()), [byId]);

  return { getCtwaAd, ctwaAdFilterOptions };
}
