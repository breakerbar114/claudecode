import { feedToListings, htmlToText, mergeAlerts, parseAlertEmail, parsePastedAlert, redfinSearchUrl, searchCeiling, zipsIn } from "./redfin";
import { mergePrefs } from "./prefs";
import { priceDrops } from "./listings";

test("search link carries your buy box", () => {
  const p = mergePrefs({ cash: 60000, reserve: 10000, stretchPct: 20, search: { area: "45402, 45410", minBeds: 3, maxPrice: 0, types: ["Single Family", "Multi-Family"] } });
  expect(zipsIn(p.search.area)).toEqual(["45402", "45410"]);
  const url = redfinSearchUrl("45402", p);
  expect(url).toMatch(/^https:\/\/www\.redfin\.com\/zipcode\/45402\/filter\//);
  expect(url).toContain("property-type=house+multifamily");
  expect(url).toContain("min-beds=3");
  // $50k deployable → DSCR reach ≈ $206.6k, +20% → ceiling ≈ $250k
  expect(searchCeiling(p)).toBeGreaterThanOrEqual(245000);
  expect(url).toMatch(/max-price=\d+k/);
});

const newListingHtml = `<html><body><table>
<tr><td><a href="https://www.redfin.com/OH/Dayton/123-Main-St-45402/home/12345678?utm_source=alert"><img src="x.jpg"></a></td></tr>
<tr><td><b>$185,000</b></td></tr><tr><td>3 Beds &middot; 2 Baths &middot; 1,400 Sq. Ft.</td></tr>
<tr><td><a href="https://www.redfin.com/OH/Dayton/123-Main-St-45402/home/12345678">123 Main St, Dayton, OH 45402</a></td></tr>
<tr><td><a href="https://click.redfin.com/ls/click?upn=https%253A%252F%252Fwww.redfin.com%252FOH%252FKettering%252F9-Oak-Ave-45429%252Fhome%252F87654321">View</a></td></tr>
<tr><td>$229,900</td></tr><tr><td>4 bd | 2.5 ba | 1,950 sqft</td></tr>
<tr><td>Est. $1,450/mo</td></tr>
</table></body></html>`;

test("new-listing alert: every home, including ones behind tracking links", () => {
  const items = parseAlertEmail({ subject: "2 new homes for your search: Dayton investor", date: "2026-11-20T14:00:00Z", html: newListingHtml });
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ id: "12345678", address: "123 Main St, Dayton, OH 45402", zip: "45402", price: 185000, beds: 3, baths: 2, sqft: 1400, event: "new" });
  expect(items[1]).toMatchObject({ id: "87654321", city: "Kettering", price: 229900, beds: 4, baths: 2.5, sqft: 1950 });
});

const priceDropHtml = `<div>Price drop on a home you're watching</div>
<div><a href="https://www.redfin.com/OH/Dayton/123-Main-St-45402/home/12345678">123 Main St</a></div>
<div>Now $172,000 <s>$185,000</s></div><div>Price dropped by $13,000 (7%)</div><div>3 beds, 2 baths</div>`;

test("price-drop alert reads old and new price, not the cut amount", () => {
  const items = parseAlertEmail({ subject: "Price drop: 123 Main St", date: "2026-11-27T10:00:00Z", html: priceDropHtml });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ event: "price-drop", price: 172000, previousPrice: 185000 });
});

test("cut amount alone still gives the old price", () => {
  const html = `<a href="https://www.redfin.com/OH/Dayton/5-Elm-St-45402/home/555">5 Elm St</a> Reduced by $10,000 — now listed at $150,000`;
  const [it] = parseAlertEmail({ subject: "Price reduced", date: "2026-11-27", html });
  expect(it).toMatchObject({ price: 150000, previousPrice: 160000 });
});

test("sold/pending notices are skipped", () => {
  const html = `<a href="https://www.redfin.com/OH/Dayton/7-Ash-St-45402/home/777">7 Ash St</a> is now Pending · $199,000`;
  expect(parseAlertEmail({ subject: "Status update", date: "2026-11-27", html })).toHaveLength(0);
});

test("plain-text alert emails work too", () => {
  const text = "New listing\n$140,000\n2 bd 1 ba 980 sq ft\nhttps://www.redfin.com/OH/Dayton/1-Pine-St-45402/home/111\n";
  expect(parseAlertEmail({ subject: "New listing", date: "2026-11-27", text })[0]).toMatchObject({ id: "111", price: 140000, beds: 2, sqft: 980 });
});

test("alerts accumulate into listings with price history and drops", () => {
  let feed = mergeAlerts({}, parseAlertEmail({ subject: "2 new homes for your search", date: "2026-11-20", html: newListingHtml }));
  feed = mergeAlerts(feed, parseAlertEmail({ subject: "Price drop: 123 Main St", date: "2026-11-27", html: priceDropHtml }));
  const ls = feedToListings(feed, new Date("2026-11-29"));
  const main = ls.find((l) => l.id === "rf-12345678")!;
  expect(main.price).toBe(172000);
  expect(priceDrops(main).count).toBe(1);
  expect(main.daysOnMarket).toBe(9);
  expect(htmlToText("<p>a&amp;b</p><p>c</p>")).toBe("a&b\nc");
});

test("pasted Gmail 'Show original' (quoted-printable) is decoded and read", () => {
  const raw = [
    "Delivered-To: me@example.com",
    "Date: Thu, 26 Nov 2026 09:15:00 -0500",
    "From: Redfin <listings@redfin.com>",
    "Subject: Price drop: 123 Main St",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    '<div><a href=3D"https://www.redfin.com/OH/Dayton/123-Main-St-45402/home/12345678">123 Ma=',
    "in St</a></div><div>Now $172,000 <s>$185,000</s></div><div>3 beds =C2=B7 2 baths</div>",
  ].join("\r\n");
  const [it] = parsePastedAlert(raw);
  expect(it).toMatchObject({ id: "12345678", price: 172000, previousPrice: 185000, event: "price-drop", beds: 3, date: "2026-11-26" });
});

test("copied alert text without links falls back to address lines", () => {
  const txt = "New listings for Dayton investor\n$139,900\n3 bd · 1 ba · 1,180 sq ft\n55 Birch Rd, Dayton, OH 45410\n$214,500\n4 bd · 2 ba\n8 Spruce Ct, Kettering, OH 45429\n";
  const items = parsePastedAlert(txt, new Date("2026-11-29"));
  expect(items.map((i) => [i.address, i.price])).toEqual([
    ["55 Birch Rd, Dayton, OH 45410", 139900],
    ["8 Spruce Ct, Kettering, OH 45429", 214500],
  ]);
});

test("details after each link are not borrowed by the next home", () => {
  const html = `<a href="https://www.redfin.com/OH/Dayton/1-A-St-45402/home/1">1 A St</a><div>$159,000</div><div>3 Beds · 1,250 Sq. Ft.</div>
<a href="https://www.redfin.com/OH/Dayton/2-B-St-45402/home/2">2 B St</a><div>$95,000</div><div>2 bd · 900 sqft</div>`;
  const items = parseAlertEmail({ subject: "2 new homes", date: "2026-11-27", html });
  expect(items.map((i) => [i.id, i.price, i.beds, i.sqft])).toEqual([["1", 159000, 3, 1250], ["2", 95000, 2, 900]]);
});
