// A made-up market for trying the deal finder before you have data. Every address is fictional and labeled "Sample".
import { Listing } from "./listings";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const STREETS = ["Maple", "Oak", "Cedar", "Elm", "Birch", "Walnut", "Hickory", "Spruce", "Willow", "Ash", "Poplar", "Linden"];
const SUFFIX = ["St", "Ave", "Dr", "Ct", "Ln", "Rd"];

export function sampleMarket(today = new Date()): { listings: Listing[]; rentals: Listing[] } {
  const r = rng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const center = { lat: 39.76, lon: -84.19 };
  const iso = (daysAgo: number) => new Date(today.getTime() - daysAgo * 864e5).toISOString().slice(0, 10);
  const addr = (i: number) => `${100 + i * 7} ${pick(STREETS)} ${pick(SUFFIX)} (Sample), Sampleton, OH 45400`;
  const jitter = () => ({ lat: center.lat + (r() - 0.5) * 0.06, lon: center.lon + (r() - 0.5) * 0.06 });

  const listings: Listing[] = [];
  for (let i = 0; i < 36; i++) {
    const beds = pick([2, 3, 3, 3, 4, 4, 5]);
    const baths = pick([1, 1.5, 2, 2, 2.5, 3]);
    const sqft = Math.round((700 + beds * 330 + r() * 400) / 10) * 10;
    const yearBuilt = pick([1925, 1948, 1956, 1962, 1971, 1985, 1998, 2006, 2016, 2025]);
    let type = pick(["Single Family", "Single Family", "Single Family", "Single Family", "Condo", "Townhouse", "Multi-Family"]);
    if (i === 7) type = "Manufactured";
    if (i === 19) type = "Land";
    const ppsf = 95 + r() * 90 + (yearBuilt > 2010 ? 60 : 0);
    const original = Math.round((sqft * ppsf) / 1000) * 1000;
    const dom = Math.round(r() < 0.3 ? 70 + r() * 120 : 5 + r() * 45);
    const drops = dom > 60 ? Math.floor(r() * 3) : r() < 0.15 ? 1 : 0;
    const history = [{ date: iso(dom), price: original }];
    let price = original;
    for (let d = 0; d < drops; d++) {
      price = Math.round((price * (0.94 + r() * 0.03)) / 1000) * 1000;
      history.push({ date: iso(Math.round(dom * (1 - (d + 1) / (drops + 1)))), price });
    }
    const listingType = i % 11 === 3 ? "Foreclosure" : i % 13 === 5 ? "Short Sale" : yearBuilt === 2025 ? "New Construction" : "Standard";
    listings.push({
      id: `sample-${i}`, address: addr(i), city: "Sampleton", state: "OH", zip: "45400", ...jitter(),
      price, beds, baths, sqft, yearBuilt, propertyType: type, units: type === "Multi-Family" ? 2 : 1,
      hoaMonthly: type === "Condo" ? Math.round(180 + r() * 260) : type === "Townhouse" ? Math.round(90 + r() * 120) : 0,
      listingType, status: "Active", listedDate: iso(dom), daysOnMarket: dom, priceHistory: history,
      relisted: i % 9 === 4, previousListPrice: i % 9 === 4 ? Math.round(original * 1.08 / 1000) * 1000 : undefined,
      source: "sample",
    });
  }

  const rentals: Listing[] = [];
  for (let i = 0; i < 40; i++) {
    const beds = pick([1, 2, 2, 3, 3, 3, 4]);
    const baths = pick([1, 1, 1.5, 2, 2]);
    const sqft = Math.round((550 + beds * 320 + r() * 300) / 10) * 10;
    const rent = Math.round((sqft * (1.05 + r() * 0.35)) / 25) * 25;
    rentals.push({
      id: `sample-r${i}`, address: `${200 + i * 5} ${pick(STREETS)} ${pick(SUFFIX)} (Sample rental), Sampleton, OH 45400`, state: "OH", zip: "45400", ...jitter(),
      price: rent, rent, beds, baths, sqft, propertyType: "Single Family", listedDate: iso(Math.round(r() * 100)), priceHistory: [], source: "sample",
    });
  }
  return { listings, rentals };
}
