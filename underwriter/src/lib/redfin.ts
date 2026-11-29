// Redfin, the legitimate way: (1) one-tap links to the exact search your buy box implies, so a manual
// "Download All" takes seconds; (2) reading Redfin's own alert emails (new listings, price drops) that land in your inbox.
import { Listing, PricePoint } from "./listings";
import { Prefs, deployable } from "./prefs";

// ---------- 1. Search links ----------
const TYPE_MAP: Record<string, string> = { "Single Family": "house", "Multi-Family": "multifamily", Townhouse: "townhouse", Condo: "condo" };

/** Highest price worth seeing: your price ceiling, or what your cash can reach, plus your negotiation room. */
export function searchCeiling(p: Prefs): number {
  const { total } = deployable(p);
  const reach = Math.max(p.loans.conventional ? total / 0.28 : 0, p.loans.dscr ? total / 0.242 : 0, p.loans.fha ? total / 0.065 : 0, p.creative.sellerFinance ? total / 0.13 : 0, total);
  const base = p.search.maxPrice > 0 ? p.search.maxPrice : reach;
  return Math.ceil((base * (1 + p.stretchPct / 100)) / 5000) * 5000;
}

export function zipsIn(area: string): string[] {
  return [...new Set((area.match(/\b\d{5}\b/g) ?? []))];
}

export function redfinSearchUrl(zip: string, p: Prefs): string {
  const types = p.search.types.map((t) => TYPE_MAP[t]).filter(Boolean);
  const filters = [
    types.length ? `property-type=${types.join("+")}` : "",
    p.search.minBeds ? `min-beds=${p.search.minBeds}` : "",
    `max-price=${Math.round(searchCeiling(p) / 1000)}k`,
  ].filter(Boolean);
  return `https://www.redfin.com/zipcode/${zip}/filter/${filters.join(",")}`;
}

// ---------- 2. Alert emails ----------
export interface AlertEmail {
  subject: string;
  date: string; // ISO
  html?: string;
  text?: string;
}

export type AlertEvent = "new" | "price-drop" | "back-on-market" | "update";

export interface AlertItem {
  id: string; // Redfin home id when we have it, else the address
  address: string;
  city?: string;
  state?: string;
  zip?: string;
  price: number;
  previousPrice?: number;
  event: AlertEvent;
  beds?: number;
  baths?: number;
  sqft?: number;
  url?: string;
  date: string; // YYYY-MM-DD the alert arrived
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", ndash: "–", mdash: "—", middot: "·", bull: "•" };
function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** HTML → text lines, keeping each link's address inline as ⟦url⟧ so a home's details stay next to its link. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => ` ${inner} ⟦${href}⟧ `)
      .replace(/<(br|\/p|\/div|\/tr|\/td|\/li|\/h\d|\/table)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const HOME_RE = /redfin\.com\/([A-Z]{2})\/([^/\s?"'⟧#]+)\/([^/\s?"'⟧#]+)\/home\/(\d+)/i;

function unwrap(url: string): string {
  // Click-tracking links wrap the real address, sometimes URL-encoded once or twice.
  let u = url;
  for (let i = 0; i < 3 && !HOME_RE.test(u) && /%(2F|25)/i.test(u); i++) {
    try {
      u = decodeURIComponent(u);
    } catch {
      break;
    }
  }
  return u;
}

function homeFromUrl(url: string): { id: string; state: string; city: string; address: string; zip?: string; url: string } | null {
  const m = unwrap(url).match(HOME_RE);
  if (!m) return null;
  const [, state, citySlug, slug, id] = m;
  const zip = slug.match(/-(\d{5})$/)?.[1];
  const street = (zip ? slug.slice(0, -6) : slug).replace(/-/g, " ").replace(/\bUnit\b/i, "Unit");
  const city = citySlug.replace(/-/g, " ");
  return { id, state: state.toUpperCase(), city, zip, address: `${street}, ${city}, ${state.toUpperCase()}${zip ? " " + zip : ""}`, url: `https://www.redfin.com/${state}/${citySlug}/${slug}/home/${id}` };
}

const AMOUNT = /\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([KkMm])?\b(?!\s*\/\s*mo)/g;
function amounts(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(AMOUNT)) {
    let n = Number(m[1].replace(/,/g, ""));
    if (m[2]) n *= /k/i.test(m[2]) ? 1e3 : 1e6;
    if (n >= 10000) out.push(n);
  }
  return out;
}

function eventOf(s: string): AlertEvent | "skip" {
  if (/\b(sold|pending|under contract|contingent)\b/i.test(s) && !/price/i.test(s)) return "skip";
  if (/price\s*(drop|reduc|cut|decrease|change)|reduced|lowered|now \$/i.test(s)) return "price-drop";
  if (/back on (the )?market|relisted/i.test(s)) return "back-on-market";
  if (/new listing|just listed|new home|new on (the )?market|newly listed|coming soon/i.test(s)) return "new";
  return "update";
}

function num(re: RegExp, s: string): number | undefined {
  const m = s.match(re);
  return m ? Number(m[1].replace(/,/g, "")) : undefined;
}

/** Pull every home out of one Redfin alert email. */
export function parseAlertEmail(e: AlertEmail): AlertItem[] {
  const text = e.html ? htmlToText(e.html) : (e.text ?? "").replace(/<(https?:[^>]+)>/g, " ⟦$1⟧ ");
  const date = (e.date || new Date().toISOString()).slice(0, 10);
  const subjectEvent = eventOf(e.subject);

  // Where each home's link appears in the text.
  type Home = { id: string; address: string; city?: string; state?: string; zip?: string; url?: string };
  const spots: { id: string; start: number; end: number; home: Home }[] = [];
  for (const m of text.matchAll(/⟦([^⟧]+)⟧|(https?:\/\/\S+)/g)) {
    const home = homeFromUrl(m[1] ?? m[2]);
    if (home) spots.push({ id: home.id, start: m.index!, end: m.index! + m[0].length, home });
  }
  // Copied text loses the links: fall back to full address lines ("123 Main St, Dayton, OH 45402").
  if (!spots.length) {
    for (const m of text.matchAll(/(\d{1,6} [A-Za-z0-9 .'#-]{2,60}?),\s*([A-Za-z .'-]{2,40}),\s*([A-Z]{2})\s+(\d{5})/g)) {
      const address = `${m[1].trim()}, ${m[2].trim()}, ${m[3]} ${m[4]}`;
      spots.push({ id: address.toLowerCase(), start: m.index!, end: m.index! + m[0].length, home: { id: address.toLowerCase(), address, city: m[2].trim(), state: m[3], zip: m[4] } });
    }
  }
  const order = [...new Set(spots.map((s) => s.id))];
  const first = (id: string) => Math.min(...spots.filter((s) => s.id === id).map((s) => s.start));
  const last = (id: string) => Math.max(...spots.filter((s) => s.id === id).map((s) => s.end));
  // Each email lays homes out one way: details after the link (Redfin's cards) or before it (copied text,
  // where the address line ends each home). A price ahead of the first home tells us which.
  const detailsFirst = order.length > 0 && amounts(text.slice(0, first(order[0])).replace(/⟦[^⟧]*⟧/g, " ")).length > 0;
  const items: AlertItem[] = [];
  order.forEach((id, k) => {
    const mine = spots.filter((s) => s.id === id);
    const prevId = order[k - 1];
    const nextId = order[k + 1];
    const from = detailsFirst ? (prevId ? last(prevId) : 0) : first(id);
    const to = detailsFirst ? last(id) : nextId ? first(nextId) : text.length;
    const block = text.slice(from, to).replace(/⟦[^⟧]*⟧/g, " ");
    const ev = eventOf(block);
    const event = ev === "skip" ? "skip" : ev !== "update" ? ev : subjectEvent === "skip" ? "update" : subjectEvent;
    if (event === "skip") return;
    // "Price drop of $10,000" names the cut, not a price: take it out before reading prices.
    const cut = num(/(?:drop(?:ped)?|reduced|cut|lowered|decrease[d]?)\s*(?:of|by)?\s*\$\s?(\d{1,3}(?:,\d{3})+|\d+)/i, block);
    const cleaned = cut ? block.replace(/(?:drop(?:ped)?|reduced|cut|lowered|decrease[d]?)\s*(?:of|by)?\s*\$\s?[\d,]+/i, " ") : block;
    const am = amounts(cleaned);
    if (!am.length) return;
    let price = am[0];
    let previousPrice: number | undefined;
    if (event === "price-drop") {
      if (am.length >= 2) {
        price = Math.min(am[0], am[1]);
        previousPrice = Math.max(am[0], am[1]);
      } else if (cut) previousPrice = price + cut;
      if (previousPrice === price) previousPrice = undefined;
    }
    const h = mine[0].home;
    items.push({
      id: h.id, address: h.address, city: h.city, state: h.state, zip: h.zip, url: h.url, date, event, price, previousPrice,
      beds: num(/(\d+(?:\.\d+)?)\s*(?:bds?|beds?|br|bedrooms?)\b/i, block),
      baths: num(/(\d+(?:\.\d+)?)\s*(?:ba|baths?|bathrooms?)\b/i, block),
      sqft: num(/(\d{1,3}(?:,\d{3})+|\d{3,5})\s*(?:sq\.?\s*ft\.?|sqft|square feet)/i, block),
    });
  });
  return items;
}

/** Decode quoted-printable (how Gmail's "Show original" shows most HTML email). */
function qpDecode(s: string): string {
  const bytes = s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  try {
    return decodeURIComponent(escape(bytes)); // the bytes are UTF-8
  } catch {
    return bytes;
  }
}

/** Whatever the user pasted: Gmail's "Show original", raw HTML, or the copied text of an alert. */
export function parsePastedAlert(raw: string, now = new Date()): AlertItem[] {
  const subject = raw.match(/^Subject:\s*(.+)$/m)?.[1]?.trim() ?? raw.trim().split("\n")[0].slice(0, 120);
  const dateHdr = raw.match(/^Date:\s*(.+)$/m)?.[1];
  const date = dateHdr && !Number.isNaN(Date.parse(dateHdr)) ? new Date(dateHdr).toISOString() : now.toISOString();
  const body = /quoted-printable/i.test(raw) ? qpDecode(raw) : raw;
  const isHtml = /<(html|a|table|div)\b/i.test(body);
  return parseAlertEmail(isHtml ? { subject, date, html: body } : { subject, date, text: body });
}

/** Everything ever seen in alerts, by home: latest details plus every price it was alerted at. */
export type AlertFeed = Record<string, { item: AlertItem; history: PricePoint[]; events: AlertEvent[]; firstSeen: string }>;

export function mergeAlerts(feed: AlertFeed, items: AlertItem[]): AlertFeed {
  const out: AlertFeed = { ...feed };
  for (const it of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
    const cur = out[it.id] ?? { item: it, history: [], events: [], firstSeen: it.date };
    const history = [...cur.history];
    if (it.previousPrice && !history.some((p) => p.price === it.previousPrice)) {
      const before = new Date(new Date(it.date).getTime() - 864e5).toISOString().slice(0, 10);
      history.push({ date: before, price: it.previousPrice });
    }
    if (!history.length || history[history.length - 1].price !== it.price) history.push({ date: it.date, price: it.price });
    history.sort((a, b) => a.date.localeCompare(b.date));
    out[it.id] = {
      item: { ...cur.item, ...Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined)) } as AlertItem,
      history,
      events: [...new Set([...cur.events, it.event])],
      firstSeen: cur.firstSeen < it.date ? cur.firstSeen : it.date,
    };
  }
  return out;
}

export function feedToListings(feed: AlertFeed, today = new Date()): Listing[] {
  return Object.values(feed).map(({ item, history, events, firstSeen }) => ({
    id: `rf-${item.id}`,
    address: item.address,
    city: item.city,
    state: item.state,
    zip: item.zip,
    price: history[history.length - 1]?.price ?? item.price,
    beds: item.beds,
    baths: item.baths,
    sqft: item.sqft,
    propertyType: undefined,
    units: 1,
    status: "Active",
    // Alerts don't say how long it's been listed; "first alerted" is the earliest we know of.
    listedDate: firstSeen,
    daysOnMarket: events.includes("new") ? Math.max(0, Math.round((today.getTime() - new Date(firstSeen).getTime()) / 864e5)) : undefined,
    priceHistory: history,
    relisted: events.includes("back-on-market"),
    url: item.url,
    source: "redfin" as const,
  }));
}
