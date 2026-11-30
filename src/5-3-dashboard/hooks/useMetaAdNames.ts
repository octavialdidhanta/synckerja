import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';

/** Nama iklan Meta (Ads Manager) per Ad ID, via meta-ads-metrics action fetchAdNames. Gagal → map kosong. */
export function useMetaAdNames(organizationId: string | null | undefined, adIds: Iterable<string | null | undefined>) {
  const ids = useMemo(
    () => [...new Set([...adIds].map((v) => String(v ?? '').trim()).filter((v) => /^\d{5,25}$/.test(v)))].sort().slice(0, 200),
    [adIds],
  );

  const { data } = useQuery({
    queryKey: ['meta-ad-names', organizationId, ids],
    queryFn: async () => {
      const { data: res, error } = await supabase.functions.invoke('meta-ads-metrics', {
        body: { organization_id: organizationId, action: 'fetchAdNames', ad_ids: ids },
      });
      if (error) {
        console.warn('[useMetaAdNames] failed', error.message);
        return new Map<string, string>();
      }
      const names = (res as { names?: Record<string, string> } | null)?.names ?? {};
      return new Map(Object.entries(names));
    },
    enabled: Boolean(organizationId) && ids.length > 0,
    staleTime: 60 * 60_000,
    retry: 1,
  });

  return data ?? EMPTY;
}

const EMPTY: ReadonlyMap<string, string> = new Map();
