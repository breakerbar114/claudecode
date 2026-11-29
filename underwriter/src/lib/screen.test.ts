import { fromRedfinCsv, fromRentCast, mergePriceMemory, parseCsv, priceDrops, Listing } from "./listings";
import { DEFAULT_PREFS, mergePrefs, Prefs } from "./prefs";
import { sampleMarket } from "./sample";
import { screenAll, screenListing, areaStats, snapshot } from "./screen";
import { defaultTerms } from "./structures";

const market = { marketRatePct: 7.28, inflationPct: 4.08, riskFreePct: 3.88 };
const today = new Date("2026-11-29T12:00:00Z");

test("CSV parser handles quotes, commas and CRLF", () => {
  const rows = parseCsv('a,b,c\r\n"1,000","say ""hi""",x\r\n');
  expect(rows).toEqual([["a", "b", "c"], ["1,000", 'say "hi"', "x"]]);
});

test("Redfin CSV import keeps active listings and maps columns", () => {
  const csv = [
    "SALE TYPE,SOLD DATE,PROPERTY TYPE,ADDRESS,CITY,STATE OR PROVINCE,ZIP OR POSTAL CODE,PRICE,BEDS,BATHS,LOCATION,SQUARE FEET,LOT SIZE,YEAR BUILT,DAYS ON MARKET,$/SQUARE FEET,HOA/MONTH,STATUS,NEXT OPEN HOUSE START TIME,NEXT OPEN HOUSE END TIME,URL (SEE https://www.redfin.com/buy-a-home/comparative-market-analysis FOR INFO ON PRICING),SOURCE,MLS#,FAVORITE,INTERESTED,LATITUDE,LONGITUDE",
    "In accordance with local MLS rules, some MLS listings are not included in the download,,,,,,,,,,,,,,,,,,,,,,,,,,",
    'MLS Listing,,Single Family Residential,12 Elm St,Dayton,OH,45402,"185,000",3,2,Old North,1400,6000,1962,64,132,,Active,,,https://www.redfin.com/x,MLS,123,N,Y,39.76,-84.19',
    "MLS Listing,,Condo/Co-op,4 Pine Ct,Dayton,OH,45402,99000,2,1,,900,,1980,12,110,250,Pending,,,,MLS,124,N,Y,39.7,-84.2",
  ].join("\n");
  const l = fromRedfinCsv(csv, today);
  expect(l).toHaveLength(1);
  expect(l[0]).toMatchObject({ address: "12 Elm St, Dayton, OH 45402", price: 185000, beds: 3, sqft: 1400, yearBuilt: 1962, daysOnMarket: 64, propertyType: "Single Family", mls: "123" });
});

test("re-importing a lower price records a price drop", () => {
  const a: Listing = { id: "1", address: "1 A", price: 200000, priceHistory: [{ date: "2026-11-01", price: 200000 }], source: "redfin" };
  const first = mergePriceMemory([a], {});
  const b = { ...a, price: 185000, priceHistory: [{ date: "2026-11-20", price: 185000 }] };
  const second = mergePriceMemory([b], first.memory);
  const d = priceDrops(second.listings[0]);
  expect(d.count).toBe(1);
  expect(d.totalPct).toBeCloseTo(7.5, 1);
});

test("RentCast history becomes price drops and a relist flag", () => {
  const l = fromRentCast({
    id: "x", formattedAddress: "1 A St", price: 180000, listedDate: "2026-09-01T00:00:00Z", daysOnMarket: 89, propertyType: "Single Family",
    history: {
      "2026-03-01": { event: "Sale Listing", price: 210000, listedDate: "2026-03-01", removedDate: "2026-05-01" },
      "2026-09-01": { event: "Sale Listing", price: 199000, listedDate: "2026-09-01" },
      "2026-10-10": { event: "Sale Listing", price: 189000, listedDate: "2026-09-01" },
    },
  });
  expect(priceDrops(l).count).toBe(2);
  expect(l.relisted).toBe(true);
  expect(l.previousListPrice).toBe(210000);
});

test("HELOC money lets you buy what your cash alone can't", () => {
  const { listings, rentals } = sampleMarket(today);
  const area = areaStats(listings);
  const l = listings.find((x) => x.propertyType === "Single Family")!;
  const noHeloc = mergePrefs({ cash: 25000, reserve: 5000, loans: { conventional: true, dscr: false, fha: false } });
  const withHeloc: Prefs = { ...noHeloc, heloc: { enabled: true, limit: 80000, ratePct: 8.5 } };
  const a = screenListing({ ...l, price: 160000 }, rentals, noHeloc, market, area);
  const b = screenListing({ ...l, price: 160000 }, rentals, withHeloc, market, area);
  const conv = (s: typeof a) => s.fits.find((f) => f.structure === "conventional")!;
  expect(conv(a).atAsking.blocker).toMatch(/more cash/);
  expect(conv(b).atAsking.helocDraw).toBeGreaterThan(0);
  expect(conv(b).atAsking.ownCash).toBe(20000);
});

test("max offer is the highest fundable price that meets targets", () => {
  const { listings, rentals } = sampleMarket(today);
  const area = areaStats(listings);
  const p = mergePrefs({ cash: 200000, reserve: 0 });
  const s = screenListing(listings[0], rentals, p, market, area);
  const f = s.fits.find((x) => x.structure === "conventional")!;
  if (f.maxOffer && f.maxOffer < listings[0].price * 1.15) {
    const c = { id: f.structure, label: "", creative: false, terms: f.terms, deal: f.deal };
    expect(snapshot(c, f.maxOffer, p).feasible).toBe(true);
    expect(snapshot(c, f.maxOffer + 2000, p).feasible).toBe(false);
  }
});

test("screening a market sorts works > stretch and explains the rest", () => {
  const { listings, rentals } = sampleMarket(today);
  const { results, summary } = screenAll(listings, rentals, { ...DEFAULT_PREFS, cash: 90000 }, market);
  expect(summary.total).toBe(36);
  const firstNo = results.findIndex((r) => r.verdict === "no" || r.verdict === "excluded");
  const lastShown = results.map((r) => r.verdict === "works" || r.verdict === "stretch").lastIndexOf(true);
  if (firstNo >= 0 && lastShown >= 0) expect(lastShown).toBeLessThan(firstNo);
  expect(results.find((r) => r.listing.propertyType === "Land")!.verdict).toBe("excluded");
  expect(results.find((r) => r.listing.propertyType === "Manufactured")!.verdict).toBe("excluded");
  expect(summary.hidden.reduce((s, h) => s + h.count, 0) + summary.works + summary.stretch).toBe(36);
});

test("creative structures are only pitched to motivated sellers", () => {
  const { listings, rentals } = sampleMarket(today);
  const area = areaStats(listings);
  const fresh = { ...listings[0], daysOnMarket: 3, priceHistory: [{ date: "2026-11-26", price: listings[0].price }], listingType: "Standard", relisted: false };
  const stale = { ...fresh, daysOnMarket: 150, priceHistory: [{ date: "2026-07-01", price: fresh.price + 20000 }, { date: "2026-10-01", price: fresh.price }] };
  const a = screenListing(fresh, rentals, DEFAULT_PREFS, market, area);
  const b = screenListing(stale, rentals, DEFAULT_PREFS, market, area);
  expect(a.fits.some((f) => f.creative)).toBe(false);
  expect(b.fits.some((f) => f.creative)).toBe(true);
  expect(defaultTerms("sellerFinance", 7, 1).downPct).toBe(10);
});
