import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import type { NewLead } from '@/shared/types/leads';
import {
  buildCtwaAdFilterOptions,
  buildLeadCtwaAdMap,
  normalizeLeadTicketId,
  type CtwaConversationRow,
  type LeadCtwaAd,
  withMetaAdName,
} from '@/5-3-dashboard/lib/leadCtwaAd';
import { useMetaAdNames } from '@/5-3-dashboard/hooks/useMetaAdNames';

const TICKET_CHUNK = 200;
const EMPTY_MAP = new Map<string, LeadCtwaAd>();

/**
 * Iklan CTWA asal tiap lead (via ticket WA-XXXX = whatsapp_conversations.ticket_id).
 * Read-only; RLS percakapan org berlaku. Gagal query → kolom kosong, halaman tetap jalan.
 */
export function useLeadCtwaAdsMap(organizationId: string | null | undefined, leads: NewLead[]) {
  const tickets = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads) {
      const t = normalizeLeadTicketId(l.ticket_id);
      if (t.startsWith('WA-')) set.add(t);
    }
    return [...set].sort();
  }, [leads]);

  const { data: rawByTicket = EMPTY_MAP, isLoading } = useQuery({
    queryKey: ['lead-ctwa-ads', organizationId, tickets],
    queryFn: async () => {
      if (!organizationId || tickets.length === 0) return new Map<string, LeadCtwaAd>();
      const rows: CtwaConversationRow[] = [];
      for (let i = 0; i < tickets.length; i += TICKET_CHUNK) {
        const chunk = tickets.slice(i, i + TICKET_CHUNK);
        const { data, error } = await supabase
          .from('whatsapp_conversations')
          .select('ticket_id, ctwa_referral, ctwa_captured_at, created_at')
          .eq('organization_id', organizationId)
          .in('ticket_id', chunk)
          .not('ctwa_referral', 'is', null);
        if (error) {
          console.warn('[useLeadCtwaAdsMap] query failed', error.message);
          return new Map<string, LeadCtwaAd>();
        }
        rows.push(...((data ?? []) as CtwaConversationRow[]));
      }
      return buildLeadCtwaAdMap(rows);
    },
    enabled: Boolean(organizationId) && tickets.length > 0,
    staleTime: 60_000,
  });

  const adIds = useMemo(() => [...rawByTicket.values()].map((a) => a.adId), [rawByTicket]);
  const adNames = useMetaAdNames(organizationId, adIds);
  const byTicket = useMemo(() => {
    if (adNames.size === 0) return rawByTicket;
    const m = new Map<string, LeadCtwaAd>();
    for (const [k, ad] of rawByTicket) m.set(k, withMetaAdName(ad, adNames));
    return m;
  }, [rawByTicket, adNames]);

  const getCtwaAdForLead = useCallback(
    (lead: NewLead): LeadCtwaAd | null => byTicket.get(normalizeLeadTicketId(lead.ticket_id)) ?? null,
    [byTicket],
  );

  const ctwaAdFilterOptions = useMemo(() => buildCtwaAdFilterOptions(byTicket.values()), [byTicket]);

  return { getCtwaAdForLead, ctwaAdFilterOptions, isLoading };
}
