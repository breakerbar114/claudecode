// Deal finder engine: for each listing, could *you* buy it with *your* money and have it cash flow?
// Tries every structure you're open to (with HELOC money for the down payment), finds the highest price
// that works, and flags signals worth knowing about (distress, owner-occupant-only, creative angles).
import { Comp, runComps } from "./comps";
import { Listing, milesBetween, priceDrops } from "./listings";
import { Deal, StructureId, Terms, requiredCoc, underwrite } from "./model";
import { Prefs, deployable } from "./prefs";
import { recommend } from "./recommend";
import { defaultTerms } from "./structures";

export interface Market {
  marketRatePct: number;
  inflationPct: number;
  riskFreePct: number;
}

export interface Signal {
  kind: "distress" | "creative" | "warning" | "value";
  label: string;
  detail: string;
}

export interface Snapshot {
  price: number;
  cashNeeded: number; // total cash to close (closing, down payment, points, rehab)
  ownCash: number; // the part from your cash
  helocDraw: number; // the part from your HELOC
  cashFlow: number;
  dscr: number;
  feasible: boolean;
  blocker?: string;
}

export interface StrategyFit {
  structure: StructureId;
  label: string;
  creative: boolean;
  /** What has to be true for this to work (creative and value-add plays). */
  assumption?: string;
  terms: Terms;
  deal: Deal;
  maxOffer: number | null;
  atAsking: Snapshot;
  atMax: Snapshot | null;
}

export type Verdict = "works" | "stretch" | "no" | "excluded";

export interface Screened {
  listing: Listing;
  rent: { perUnit: number; source: string; comps: Comp[] };
  signals: Signal[];
  excluded?: string;
  fits: StrategyFit[];
  best: StrategyFit | null;
  verdict: Verdict;
  /** % off asking needed for the best strategy to work (0 when it works at asking). */
  discountPct: number;
  /** Why it doesn't work, for hidden listings. */
  reason?: string;
  score: number;
}

const BASE: Omit<Deal, "price" | "marketValue" | "arv" | "units" | "rent" | "marketRatePct" | "inflationPct" | "riskFreePct"> = {
  otherIncome: 0, vacancyPct: 7, mgmtPct: 10, repairsPct: 7, capexPct: 7, taxRatePct: 1.1, taxesAnnualActual: 0, reassessTaxes: true,
  insuranceAnnual: 1500, hoaMonthly: 0, utilitiesMonthly: 0, otherExpMonthly: 0, closingCostPct: 3, rehab: 0, rentGrowthPct: 3,
  expenseGrowthPct: 3.5, appreciationPct: 3, holdYears: 7, sellingCostPct: 7,
};

const DISTRESS_TYPES = /foreclos|short sale|bank|reo|auction|hud|real estate owned/i;

// ---------- Rent ----------
export function rentFor(l: Listing, rentals: Listing[], p: Prefs, now = Date.now()): { perUnit: number; source: string; comps: Comp[] } {
  const units = Math.max(l.units ?? 1, 1);
  const near = rentals
    .map((r) => ({ r, d: milesBetween(l, r) }))
    .filter(({ r, d }) => (d != null ? d <= 3 : !!l.zip && r.zip === l.zip))
    .sort((a, b) => (a.d ?? 9) - (b.d ?? 9))
    .slice(0, 30);
  const comps: Comp[] = near.map(({ r, d }) => ({
    id: r.id, address: r.address, amount: r.rent ?? r.price, beds: r.beds, baths: r.baths, sqft: r.sqft, yearBuilt: r.yearBuilt,
    distance: d, date: r.listedDate, include: true, source: "rentcast",
  }));
  const subject = { beds: l.beds != null ? Math.round(l.beds / units) : undefined, baths: l.baths != null ? l.baths / units : undefined, sqft: l.sqft ? l.sqft / units : undefined };
  const res = runComps(comps, subject, now, "rent");
  if (res.recommended) return { perUnit: res.recommended, source: `${res.used} rental comps`, comps };
  // No comps close enough: rent per sqft from whatever rentals we have, or your setting.
  const withSqft = rentals.filter((r) => r.sqft && (r.rent ?? r.price));
  const ppsf = withSqft.length >= 3 ? median(withSqft.map((r) => (r.rent ?? r.price) / r.sqft!)) : p.rentPerSqft;
  const sqftPerUnit = l.sqft ? l.sqft / units : 1100;
  return {
    perUnit: Math.round((ppsf * sqftPerUnit) / 25) * 25,
    source: withSqft.length >= 3 ? `Area rent $${ppsf.toFixed(2)}/sqft (${withSqft.length} rentals)` : `Rough: $${ppsf.toFixed(2)}/sqft (your setting)`,
    comps,
  };
}

// ---------- Signals ----------
export interface AreaStats {
  medianDom: number | null;
  medianPpsf: number | null;
}

export function areaStats(listings: Listing[]): AreaStats {
  const dom = listings.map((l) => l.daysOnMarket).filter((d): d is number => d != null);
  const ppsf = listings.filter((l) => l.sqft && l.price).map((l) => l.price / l.sqft!);
  return { medianDom: dom.length >= 5 ? median(dom) : null, medianPpsf: ppsf.length >= 5 ? median(ppsf) : null };
}

export function exclusion(l: Listing, p: Prefs): string | undefined {
  const t = (l.propertyType ?? "").toLowerCase();
  if (t.includes("land") || t.includes("lot")) return "Land, not a rental";
  if (t.includes("manufactured") || t.includes("mobile")) return "Manufactured home: hard to finance, often on leased land";
  if (t.includes("co-op") || t.includes("coop")) return "Co-op: boards rarely allow renting";
  if (t.includes("timeshare")) return "Timeshare";
  if (/55\+|senior|age.restricted/i.test(l.propertyType ?? "")) return "Age-restricted community";
  if (l.status && /sold|pending|contingent|off market|inactive/i.test(l.status)) return "Not actively for sale";
  if (p.search.minBeds && l.beds != null && l.beds < p.search.minBeds) return `Fewer than ${p.search.minBeds} beds`;
  if (p.search.types.length && l.propertyType && !p.search.types.some((x) => t.includes(x.toLowerCase().split(" ")[0]))) return `${l.propertyType}: not in your property types`;
  if (p.search.maxPrice && l.price > p.search.maxPrice * (1 + p.stretchPct / 100)) return "Above your price ceiling, even with negotiation";
  return undefined;
}

export function signalsFor(l: Listing, rentPerUnit: number, area: AreaStats): Signal[] {
  const s: Signal[] = [];
  const drops = priceDrops(l);
  if (drops.count > 0)
    s.push({ kind: "distress", label: `${drops.count} price drop${drops.count > 1 ? "s" : ""} (−${drops.totalPct.toFixed(0)}%)`, detail: `Listed at $${Math.round(drops.original).toLocaleString()}, now $${l.price.toLocaleString()}. Sellers who've already cut are more open to offers.` });
  if (l.daysOnMarket != null && l.daysOnMarket >= Math.max(60, (area.medianDom ?? 40) * 1.5))
    s.push({ kind: "distress", label: `${l.daysOnMarket} days listed`, detail: `Area median is ${area.medianDom ?? "unknown"} days. A stale listing usually means a seller ready to negotiate.` });
  if (l.listingType && DISTRESS_TYPES.test(l.listingType))
    s.push({ kind: "distress", label: l.listingType, detail: "Distressed sale: often priced to move, usually sold as-is. Budget an inspection and rehab." });
  if (l.relisted)
    s.push({ kind: "distress", label: "Relisted", detail: `Pulled off the market and listed again${l.previousListPrice ? ` (was $${l.previousListPrice.toLocaleString()})` : ""}. A failed sale or a frustrated seller.` });
  if (area.medianPpsf && l.sqft) {
    const ppsf = l.price / l.sqft;
    const below = (1 - ppsf / area.medianPpsf) * 100;
    if (below >= 15) s.push({ kind: "value", label: `${below.toFixed(0)}% below area $/sqft`, detail: `$${ppsf.toFixed(0)}/sqft vs $${area.medianPpsf.toFixed(0)} for this area. Either a deal or a house that needs work.` });
  }
  if (s.some((x) => x.kind === "distress"))
    s.push({ kind: "creative", label: "Pitch terms", detail: "A motivated seller is the best candidate for seller financing or subject-to. Ask the agent how long they've owned it and whether there's a mortgage." });
  const t = (l.propertyType ?? "").toLowerCase();
  if (t.includes("condo") || t.includes("town") || (l.hoaMonthly ?? 0) > 0)
    s.push({ kind: "warning", label: "HOA: check rental rules", detail: "Many HOAs cap or ban rentals, or require a 1–2 year owner-occupancy first. Ask for the CC&Rs before offering." });
  if ((l.hoaMonthly ?? 0) > 300) s.push({ kind: "warning", label: `HOA $${l.hoaMonthly}/mo`, detail: "High dues eat cash flow and tend to rise." });
  if ((l.listingType && /new construction/i.test(l.listingType)) || (l.yearBuilt && l.yearBuilt >= new Date().getFullYear() - 1))
    s.push({ kind: "warning", label: "New build", detail: "New construction carries a premium owner-occupants pay for. Rents rarely justify it." });
  if ((l.units ?? 1) > 1 && t.includes("multi")) s.push({ kind: "warning", label: "Verify unit count", detail: "Unit count wasn't in the data, so 2 units are assumed." });
  const ratio = (rentPerUnit * (l.units ?? 1)) / l.price;
  if (ratio < 0.005) s.push({ kind: "warning", label: `Rent ${(ratio * 100).toFixed(2)}% of price`, detail: "Priced for owner-occupants: rent can't carry this price with normal financing." });
  return s;
}

// ---------- Strategies ----------
export interface Candidate {
  id: StructureId;
  label: string;
  creative: boolean;
  assumption?: string;
  terms: Terms;
  deal: Deal;
}

function candidates(l: Listing, base: Deal, p: Prefs, m: Market, sig: Signal[], area: AreaStats): Candidate[] {
  const out: Candidate[] = [];
  const t = (id: StructureId) => defaultTerms(id, m.marketRatePct, l.price);
  const units = base.units;
  const motivated = sig.some((s) => s.kind === "distress");
  if (p.loans.conventional && units <= 4) out.push({ id: "conventional", label: "Conventional loan", creative: false, terms: t("conventional"), deal: base });
  if (p.loans.dscr) out.push({ id: "dscr", label: "DSCR loan", creative: false, terms: t("dscr"), deal: base });
  if (p.loans.fha && units <= 4) out.push({ id: "fha", label: "FHA (you live in one unit)", creative: false, terms: t("fha"), deal: base });

  // Value-add with hard money: only when the listing looks like it needs work or is priced below the area.
  const valueAdd = sig.some((s) => s.kind === "value" || /foreclos|bank|reo|auction|hud/i.test(s.label));
  if (p.hardMoney.enabled && valueAdd && l.sqft && area.medianPpsf) {
    const arv = Math.round((area.medianPpsf * l.sqft) / 1000) * 1000;
    const rehab = Math.max(15000, Math.round((l.price * 0.12) / 1000) * 1000);
    if (arv > l.price + rehab * 1.1) {
      out.push({
        id: "brrrr", label: "BRRRR with hard money", creative: false,
        assumption: `If ~$${rehab.toLocaleString()} of work brings it to the area's $${area.medianPpsf.toFixed(0)}/sqft (ARV ≈ $${arv.toLocaleString()})`,
        terms: { ...t("brrrr"), hmLtcPct: p.hardMoney.ltcPct, hmRatePct: p.hardMoney.ratePct, hmPointsPct: p.hardMoney.pointsPct },
        deal: { ...base, rehab, arv },
      });
    }
  }
  // Creative structures only for sellers who look motivated: that's who says yes to terms.
  if (motivated && p.creative.sellerFinance)
    out.push({ id: "sellerFinance", label: "Seller financing", creative: true, assumption: "If the seller owns it free and clear and will carry the note (10% down, 5%, 30-yr, 7-yr balloon)", terms: t("sellerFinance"), deal: base });
  if (motivated && p.creative.subto)
    out.push({
      id: "hybrid", label: "Subject-to + seller carry", creative: true,
      assumption: "If the seller has a ~3% loan from 2020–21 (assumed ~70% of price) and carries their equity at 0%",
      terms: { ...t("hybrid"), existingBalance: Math.round(l.price * 0.7), existingRatePct: 3.25, existingYearsLeft: 25 },
      deal: base,
    });
  if (motivated && p.creative.morby && p.loans.dscr)
    out.push({ id: "morby", label: "Morby method", creative: true, assumption: "If the seller carries 15% as a 0% second behind your DSCR loan", terms: t("morby"), deal: base });
  return out;
}

export function snapshot(c: Candidate, price: number, p: Prefs): Snapshot {
  const funds = deployable(p);
  const base = underwrite(c.id, { ...c.deal, helocDraw: 0 }, c.terms, price, true);
  const need = Math.max(0, base.financing.cashToClose);
  const ownCash = Math.min(need, funds.own);
  const helocDraw = Math.max(0, need - funds.own);
  const tg = p.targets;
  if (helocDraw > funds.heloc) {
    return { price, cashNeeded: need, ownCash, helocDraw, cashFlow: base.cashFlow, dscr: base.dscr, feasible: false, blocker: `needs $${Math.round(need - funds.total).toLocaleString()} more cash than you can deploy` };
  }
  const r = helocDraw > 0 ? underwrite(c.id, { ...c.deal, helocDraw, helocRatePct: p.heloc.ratePct }, c.terms, price, true) : base;
  const minCf = tg.minCashFlow * Math.max(c.deal.units, 1);
  let blocker: string | undefined;
  if (r.cashFlow < minCf) blocker = `cash flow ${r.cashFlow < 0 ? "−" : ""}$${Math.abs(Math.round(r.cashFlow)).toLocaleString()}/mo vs your $${minCf} target`;
  else if (tg.useDscr && r.dscr < tg.minDscr) blocker = `DSCR ${r.dscr.toFixed(2)} under ${tg.minDscr}`;
  else if (r.coc < requiredCoc(c.id, c.deal, tg)) blocker = `cash-on-cash ${r.coc.toFixed(1)}% under your ${requiredCoc(c.id, c.deal, tg).toFixed(1)}% floor`;
  else if (c.id === "brrrr" && (r.financing.cashLeftInDeal ?? 0) > tg.maxCashLeft) blocker = `leaves $${Math.round(r.financing.cashLeftInDeal ?? 0).toLocaleString()} in after the refi`;
  return { price, cashNeeded: need, ownCash, helocDraw, cashFlow: r.cashFlow, dscr: r.dscr, feasible: !blocker, blocker };
}

/** Highest price (to $1,000) where the structure is fundable with your money and meets your targets. */
export function maxOfferFor(c: Candidate, asking: number, p: Prefs): number | null {
  const ok = (x: number) => snapshot(c, x, p).feasible;
  let lo = Math.round(asking * 0.4);
  let hi = Math.round(asking * 1.15);
  if (ok(hi)) return hi;
  if (!ok(lo)) return null;
  while (hi - lo > 250) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo / 1000) * 1000;
}

/** Max offer for the underwriter screen: same funding-aware test as the deal finder, anchored on the deal's price. */
export function maxOfferWithFunds(id: StructureId, deal: Deal, terms: Terms, p: Prefs): { price: number | null; capped: boolean } {
  const c: Candidate = { id, label: "", creative: false, terms, deal: { ...deal, helocDraw: 0 } };
  const anchor = Math.max(deal.price, deal.marketValue || 0, 1000);
  const ok = (x: number) => snapshot(c, x, p).feasible;
  let lo = 1000;
  let hi = anchor * 2;
  if (ok(hi)) return { price: hi, capped: true };
  if (!ok(lo)) return { price: null, capped: false };
  while (hi - lo > 250) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  // Same $1,000 rounding as the deal finder, so both screens quote the same max offer.
  return { price: Math.floor(lo / 1000) * 1000, capped: false };
}

export function screenListing(l: Listing, rentals: Listing[], p: Prefs, m: Market, area: AreaStats): Screened {
  const rent = rentFor(l, rentals, p);
  const signals = signalsFor(l, rent.perUnit, area);
  const units = Math.max(l.units ?? 1, 1);
  const excluded = exclusion(l, p);
  const empty: Screened = { listing: l, rent, signals, excluded, fits: [], best: null, verdict: "excluded", discountPct: 100, reason: excluded, score: -1 };
  if (excluded || !(l.price > 0)) return empty;

  const recs = recommend({ units, state: l.state ?? null, yearBuilt: l.yearBuilt, marketValue: l.price, comps: null, rentAvmPerUnit: rent.perUnit, currentRent: rent.perUnit * units });
  const deal: Deal = {
    ...BASE,
    price: l.price, marketValue: l.price, arv: l.price, units,
    rent: rent.perUnit * units,
    hoaMonthly: l.hoaMonthly ?? 0,
    marketRatePct: m.marketRatePct, inflationPct: m.inflationPct, riskFreePct: m.riskFreePct,
    vacancyPct: recs.vacancyPct?.value ?? 7, mgmtPct: recs.mgmtPct?.value ?? 10, repairsPct: recs.repairsPct?.value ?? 7, capexPct: recs.capexPct?.value ?? 7,
    taxRatePct: recs.taxRatePct?.value ?? 1.2, insuranceAnnual: recs.insuranceAnnual?.value ?? Math.round(l.price * 0.007),
  };

  const fits: StrategyFit[] = candidates(l, deal, p, m, signals, area).map((c) => {
    const maxOffer = maxOfferFor(c, l.price, p);
    return {
      structure: c.id, label: c.label, creative: c.creative, assumption: c.assumption, terms: c.terms, deal: c.deal,
      maxOffer,
      atAsking: snapshot(c, l.price, p),
      atMax: maxOffer ? snapshot(c, Math.min(maxOffer, l.price), p) : null,
    };
  });
  // Prefer plain financing when it works as well as a creative pitch: fewer things have to go right.
  const ranked = [...fits].sort((a, b) => (b.maxOffer ?? 0) - (a.maxOffer ?? 0) || Number(a.creative) - Number(b.creative));
  const plainWorks = ranked.find((f) => !f.creative && f.maxOffer != null && f.maxOffer >= l.price);
  const best = plainWorks ?? ranked[0] ?? null;
  const bestOffer = best?.maxOffer ?? null;
  const discountPct = bestOffer == null ? 100 : Math.max(0, (1 - bestOffer / l.price) * 100);
  const verdict: Verdict = bestOffer == null ? "no" : bestOffer >= l.price ? "works" : discountPct <= p.stretchPct ? "stretch" : "no";
  const reason =
    verdict === "no"
      ? !fits.length
        ? "None of your financing options fit this property"
        : bestOffer == null
          ? `Doesn't work at any price: ${best?.atAsking.blocker ?? "targets not met"}`
          : `Needs ${discountPct.toFixed(0)}% off (more than your ${p.stretchPct}% negotiation room)`
      : undefined;
  const distress = signals.filter((s) => s.kind === "distress").length;
  const score = (verdict === "works" ? 300 : verdict === "stretch" ? 200 : 0) - discountPct + distress * 4 + (best?.atMax?.cashFlow ?? 0) / 50;
  return { listing: l, rent, signals, fits, best, verdict, discountPct, reason, score };
}

export interface ScreenSummary {
  total: number;
  works: number;
  stretch: number;
  hidden: { reason: string; count: number }[];
}

export function screenAll(listings: Listing[], rentals: Listing[], p: Prefs, m: Market): { results: Screened[]; summary: ScreenSummary } {
  const area = areaStats(listings);
  const results = listings.map((l) => screenListing(l, rentals, p, m, area)).sort((a, b) => b.score - a.score);
  const hiddenMap = new Map<string, number>();
  for (const r of results) {
    if (r.verdict === "works" || r.verdict === "stretch") continue;
    const key = r.verdict === "excluded" ? r.excluded! : r.reason?.startsWith("Needs") ? `Needs more than ${p.stretchPct}% off` : r.reason?.includes("more cash") ? "Needs more cash than you can deploy" : "Doesn't cash flow at any price";
    hiddenMap.set(key, (hiddenMap.get(key) ?? 0) + 1);
  }
  return {
    results,
    summary: {
      total: results.length,
      works: results.filter((r) => r.verdict === "works").length,
      stretch: results.filter((r) => r.verdict === "stretch").length,
      hidden: [...hiddenMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
  };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
