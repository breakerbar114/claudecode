// For-sale and for-rent listings from RentCast or a Redfin CSV export, normalized to one shape.

export interface PricePoint {
  date: string; // YYYY-MM-DD
  price: number;
}

export interface Listing {
  id: string;
  address: string;
  city?: string;
  state?: string;
  zip?: string;
  lat?: number;
  lon?: number;
  price: number;
  beds?: number;
  baths?: number;
  sqft?: number;
  lotSize?: number;
  yearBuilt?: number;
  propertyType?: string; // "Single Family", "Condo", "Multi-Family", "Townhouse", "Manufactured", "Land", "Co-op"…
  units?: number;
  hoaMonthly?: number;
  /** "Standard", "Foreclosure", "Short Sale", "Bank Owned", "Auction", "New Construction"… */
  listingType?: string;
  status?: string;
  listedDate?: string;
  daysOnMarket?: number;
  /** Price over time for the current listing, oldest first. */
  priceHistory: PricePoint[];
  /** The same house was listed before and taken off the market. */
  relisted?: boolean;
  previousListPrice?: number;
  mls?: string;
  url?: string;
  source: "rentcast" | "redfin" | "sample";
  /** Only for rentals: monthly rent. */
  rent?: number;
}

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};
const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined);

export function unitsFor(type?: string, explicit?: number): number {
  if (explicit && explicit > 0) return explicit;
  const t = (type ?? "").toLowerCase();
  if (t.includes("duplex")) return 2;
  if (t.includes("triplex")) return 3;
  if (t.includes("quad") || t.includes("fourplex")) return 4;
  if (t.includes("multi")) return 2; // unknown unit count: assume a duplex and flag it
  return 1;
}

/** RentCast /v1/listings/sale or /v1/listings/rental/long-term record → Listing. */
export function fromRentCast(r: Record<string, any>, rental = false): Listing {
  const listed = day(r.listedDate);
  // History is keyed by date. Entries in the current listing cycle carry its price changes;
  // an earlier entry that was removed means the house was pulled and relisted.
  const events = Object.entries((r.history ?? {}) as Record<string, any>)
    .map(([date, e]) => ({ date: day(date)!, price: num(e?.price), listed: day(e?.listedDate), removed: day(e?.removedDate) }))
    .filter((e) => e.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const current = events.filter((e) => !listed || e.date >= listed || e.listed === listed);
  const priceHistory: PricePoint[] = [];
  for (const e of current) if (e.price && priceHistory[priceHistory.length - 1]?.price !== e.price) priceHistory.push({ date: e.date, price: e.price });
  const price = num(r.price) ?? 0;
  if (!priceHistory.length || priceHistory[priceHistory.length - 1].price !== price) priceHistory.push({ date: day(r.lastSeenDate) ?? listed ?? new Date().toISOString().slice(0, 10), price });
  const earlier = events.filter((e) => listed && e.date < listed && e.removed);
  return {
    id: String(r.id ?? r.formattedAddress),
    address: r.formattedAddress ?? [r.addressLine1, r.city, r.state, r.zipCode].filter(Boolean).join(", "),
    city: r.city,
    state: r.state,
    zip: r.zipCode,
    lat: num(r.latitude),
    lon: num(r.longitude),
    price,
    beds: num(r.bedrooms),
    baths: num(r.bathrooms),
    sqft: num(r.squareFootage),
    lotSize: num(r.lotSize),
    yearBuilt: num(r.yearBuilt),
    propertyType: r.propertyType,
    units: unitsFor(r.propertyType, num(r.features?.unitCount)),
    hoaMonthly: num(r.hoa?.fee),
    listingType: r.listingType,
    status: r.status,
    listedDate: listed,
    daysOnMarket: num(r.daysOnMarket),
    priceHistory,
    relisted: earlier.length > 0,
    previousListPrice: earlier.length ? earlier[earlier.length - 1].price : undefined,
    mls: r.mlsNumber,
    source: "rentcast",
    rent: rental ? price : undefined,
  };
}

/** Minimal CSV parser that handles quoted fields with commas and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Redfin "Download All" CSV → Listings (active and coming-soon only). */
export function fromRedfinCsv(text: string, today = new Date()): Listing[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toUpperCase());
  const col = (name: string) => head.findIndex((h) => h === name || h.startsWith(name));
  const C = {
    type: col("PROPERTY TYPE"), addr: col("ADDRESS"), city: col("CITY"), state: col("STATE"), zip: col("ZIP"), price: col("PRICE"),
    beds: col("BEDS"), baths: col("BATHS"), sqft: col("SQUARE FEET"), lot: col("LOT SIZE"), year: col("YEAR BUILT"), dom: col("DAYS ON MARKET"),
    hoa: col("HOA"), status: col("STATUS"), url: col("URL"), mls: col("MLS#"), lat: col("LATITUDE"), lon: col("LONGITUDE"), sale: col("SALE TYPE"),
  };
  if (C.addr < 0 || C.price < 0) throw new Error("This doesn't look like a Redfin export: it needs ADDRESS and PRICE columns.");
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const out: Listing[] = [];
  for (const r of rows.slice(1)) {
    const price = num(get(r, C.price));
    const status = get(r, C.status);
    if (!price || /sold|pending|contingent/i.test(status)) continue;
    const dom = num(get(r, C.dom));
    const listed = dom != null ? new Date(today.getTime() - dom * 864e5).toISOString().slice(0, 10) : undefined;
    const type = get(r, C.type).replace("Single Family Residential", "Single Family").replace("Mobile/Manufactured Home", "Manufactured");
    const address = [get(r, C.addr), get(r, C.city), `${get(r, C.state)} ${get(r, C.zip)}`.trim()].filter(Boolean).join(", ");
    out.push({
      id: get(r, C.mls) || address,
      address,
      city: get(r, C.city) || undefined,
      state: get(r, C.state) || undefined,
      zip: get(r, C.zip) || undefined,
      lat: num(get(r, C.lat)),
      lon: num(get(r, C.lon)),
      price,
      beds: num(get(r, C.beds)),
      baths: num(get(r, C.baths)),
      sqft: num(get(r, C.sqft)),
      lotSize: num(get(r, C.lot)),
      yearBuilt: num(get(r, C.year)),
      propertyType: type || undefined,
      units: unitsFor(type),
      hoaMonthly: num(get(r, C.hoa)),
      listingType: /new construction/i.test(get(r, C.sale)) ? "New Construction" : undefined,
      status: status || "Active",
      listedDate: listed,
      daysOnMarket: dom,
      priceHistory: [{ date: today.toISOString().slice(0, 10), price }],
      mls: get(r, C.mls) || undefined,
      url: get(r, C.url) || undefined,
      source: "redfin",
    });
  }
  return out;
}

/**
 * Redfin's CSV has no price history, so the app remembers what it saw. Each import adds today's price
 * for every listing; a lower price than last time becomes a recorded price drop.
 */
export type PriceMemory = Record<string, PricePoint[]>;
export function mergePriceMemory(listings: Listing[], memory: PriceMemory): { listings: Listing[]; memory: PriceMemory } {
  const mem: PriceMemory = { ...memory };
  const out = listings.map((l) => {
    const key = (l.mls || l.address).toLowerCase();
    const seen = [...(mem[key] ?? [])];
    for (const p of l.priceHistory) if (!seen.length || seen[seen.length - 1].price !== p.price) seen.push(p);
    mem[key] = seen.slice(-12);
    return seen.length > l.priceHistory.length ? { ...l, priceHistory: seen } : l;
  });
  return { listings: out, memory: mem };
}

export function priceDrops(l: Listing): { count: number; totalPct: number; original: number } {
  const h = l.priceHistory;
  let count = 0;
  for (let i = 1; i < h.length; i++) if (h[i].price < h[i - 1].price) count++;
  const original = h.length ? Math.max(...h.map((p) => p.price)) : l.price;
  return { count, totalPct: original > 0 ? ((original - l.price) / original) * 100 : 0, original };
}

/** Miles between two points. */
export function milesBetween(a: { lat?: number; lon?: number }, b: { lat?: number; lon?: number }): number | undefined {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return undefined;
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
