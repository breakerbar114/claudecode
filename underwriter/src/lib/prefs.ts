// "My buy box": what you can bring to a deal. The deal finder only shows listings you could actually buy with it.
import type { Targets } from "./model";

export interface Prefs {
  /** Cash you can put into one deal today (down payment, closing, points, rehab). */
  cash: number;
  /** Cash you won't touch: kept for repairs and vacancies after closing. */
  reserve: number;
  heloc: { enabled: boolean; limit: number; ratePct: number };
  hardMoney: { enabled: boolean; ltcPct: number; ratePct: number; pointsPct: number };
  /** Loans you can qualify for. */
  loans: { conventional: boolean; dscr: boolean; fha: boolean };
  /** Creative structures you're willing to pitch to a seller. */
  creative: { sellerFinance: boolean; subto: boolean; morby: boolean };
  targets: Targets;
  /** How far above your max offer a listing can be and still show, betting you can negotiate it down. */
  stretchPct: number;
  search: { area: string; minBeds: number; maxPrice: number; types: string[] };
  /** Used only when there are no rental comps (Redfin import without RentCast). */
  rentPerSqft: number;
}

export const DEFAULT_PREFS: Prefs = {
  cash: 60000,
  reserve: 10000,
  heloc: { enabled: false, limit: 50000, ratePct: 8.5 },
  hardMoney: { enabled: false, ltcPct: 90, ratePct: 12, pointsPct: 2 },
  loans: { conventional: true, dscr: true, fha: false },
  creative: { sellerFinance: true, subto: true, morby: false },
  targets: { minCashFlow: 200, minDscr: 1.25, minCoc: 8, useDscr: true, useCoc: false, maxCashLeft: 10000, beatInflation: true, cashHurdle: "inflation", cashPremiumPct: 2 },
  stretchPct: 20,
  search: { area: "", minBeds: 2, maxPrice: 0, types: ["Single Family", "Multi-Family", "Townhouse", "Condo"] },
  rentPerSqft: 1.1,
};

export function mergePrefs(saved: Partial<Prefs> | null | undefined): Prefs {
  const s = saved ?? {};
  return {
    ...DEFAULT_PREFS,
    ...s,
    heloc: { ...DEFAULT_PREFS.heloc, ...(s.heloc ?? {}) },
    hardMoney: { ...DEFAULT_PREFS.hardMoney, ...(s.hardMoney ?? {}) },
    loans: { ...DEFAULT_PREFS.loans, ...(s.loans ?? {}) },
    creative: { ...DEFAULT_PREFS.creative, ...(s.creative ?? {}) },
    targets: { ...DEFAULT_PREFS.targets, ...(s.targets ?? {}) },
    search: { ...DEFAULT_PREFS.search, ...(s.search ?? {}) },
  };
}

/** Cash you can deploy: your cash minus reserve, plus whatever HELOC room you have. */
export function deployable(p: Prefs): { own: number; heloc: number; total: number } {
  const own = Math.max(0, p.cash - p.reserve);
  const heloc = p.heloc.enabled ? Math.max(0, p.heloc.limit) : 0;
  return { own, heloc, total: own + heloc };
}
