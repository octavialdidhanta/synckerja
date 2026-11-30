import { describe, expect, it } from "vitest";
import {
  CTWA_AD_FILTER_ANY,
  CTWA_AD_FILTER_NONE,
  buildCtwaAdFilterOptions,
  buildLeadCtwaAdMap,
  matchesCtwaAdFilter,
} from "./leadCtwaAd";

describe("leadCtwaAd", () => {
  const rows = [
    {
      ticket_id: "wa-aaa",
      ctwa_referral: { source_id: "120001", headline: "Hidden Gem PIK", source_url: "https://fb.me/x" },
      ctwa_captured_at: "2026-11-25T10:00:00Z",
    },
    {
      ticket_id: "WA-AAA",
      ctwa_referral: { source_id: "120002", headline: "Sop Sumsum" },
      ctwa_captured_at: "2026-11-24T10:00:00Z",
    },
    { ticket_id: "WA-BBB", ctwa_referral: { source_id: "999888777666" }, ctwa_captured_at: null },
    { ticket_id: "WA-CCC", ctwa_referral: null, ctwa_captured_at: null },
    { ticket_id: null, ctwa_referral: { source_id: "1" }, ctwa_captured_at: null },
  ];

  it("maps ticket to earliest ad and falls back to ad id label", () => {
    const m = buildLeadCtwaAdMap(rows);
    expect(m.size).toBe(2);
    expect(m.get("WA-AAA")?.adId).toBe("120002");
    expect(m.get("WA-BBB")?.label).toBe("Iklan …777666");
    expect(m.has("WA-CCC")).toBe(false);
  });

  it("builds unique sorted filter options", () => {
    const m = buildLeadCtwaAdMap(rows);
    expect(buildCtwaAdFilterOptions(m.values())).toEqual([
      { id: "999888777666", name: "Iklan …777666" },
      { id: "120002", name: "Sop Sumsum" },
    ]);
  });

  it("matches filters", () => {
    const ad = buildLeadCtwaAdMap(rows).get("WA-AAA")!;
    expect(matchesCtwaAdFilter(ad, "all")).toBe(true);
    expect(matchesCtwaAdFilter(ad, CTWA_AD_FILTER_ANY)).toBe(true);
    expect(matchesCtwaAdFilter(null, CTWA_AD_FILTER_ANY)).toBe(false);
    expect(matchesCtwaAdFilter(null, CTWA_AD_FILTER_NONE)).toBe(true);
    expect(matchesCtwaAdFilter(ad, "120002")).toBe(true);
    expect(matchesCtwaAdFilter(ad, "120001")).toBe(false);
  });
});

import { isCtwaOutcomePending } from "./leadCtwaAd";

describe("isCtwaOutcomePending", () => {
  it("is pending until converted or closed", () => {
    expect(isCtwaOutcomePending("Open")).toBe(true);
    expect(isCtwaOutcomePending(null)).toBe(true);
    expect(isCtwaOutcomePending("Converted")).toBe(false);
    expect(isCtwaOutcomePending("Resolve")).toBe(false);
    expect(isCtwaOutcomePending("lost")).toBe(false);
  });
});

import { withMetaAdName } from "./leadCtwaAd";

describe("withMetaAdName", () => {
  it("uses Meta ad name when available", () => {
    const ad = buildLeadCtwaAdMap([
      { ticket_id: "WA-1", ctwa_referral: { source_id: "555", headline: "WhatsApp sekarang" }, ctwa_captured_at: null },
    ]).get("WA-1")!;
    expect(withMetaAdName(ad, new Map([["555", "Hidden Gem PIK 1"]])).label).toBe("Hidden Gem PIK 1");
    expect(withMetaAdName(ad, new Map()).label).toBe("WhatsApp sekarang");
  });
});
