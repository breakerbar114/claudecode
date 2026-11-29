import { useMemo, useRef, useState } from "react";
import { Listing, PriceMemory, fromRedfinCsv, fromRentCast, mergePriceMemory, priceDrops } from "../lib/listings";
import { Prefs, deployable } from "../lib/prefs";
import { Market, Screened, StrategyFit, screenAll } from "../lib/screen";
import { sampleMarket } from "../lib/sample";
import { Keys, scanArea, store } from "../lib/api";
import { money } from "../lib/model";

interface Scan {
  label: string;
  source: "rentcast" | "redfin" | "sample";
  at: string;
  listings: Listing[];
  rentals: Listing[];
}

type Filter = "matches" | "works" | "stretch" | "distress" | "creative" | "all";
type Sort = "fit" | "cashflow" | "dom" | "drop" | "price";

const FILTERS: [Filter, string][] = [
  ["matches", "All matches"],
  ["works", "Works at asking"],
  ["stretch", "Needs negotiation"],
  ["distress", "Motivated seller"],
  ["creative", "Creative angle"],
  ["all", "Everything"],
];

export function DealFinder({ prefs, setPrefs, market, keys, hosted, onOpen }: {
  prefs: Prefs;
  setPrefs: (f: (p: Prefs) => Prefs) => void;
  market: Market;
  keys: Keys;
  hosted: boolean;
  onOpen: (s: Screened, f: StrategyFit) => void;
}) {
  const [scan, setScan] = useState<Scan | null>(() => store.get<Scan | null>("uw:scan", null));
  const [area, setArea] = useState(prefs.search.area);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("matches");
  const [sort, setSort] = useState<Sort>("fit");
  const [open, setOpen] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const keep = (s: Scan) => {
    setScan(s);
    setOpen(null);
    store.set("uw:scan", s);
  };

  async function runScan(e?: React.FormEvent) {
    e?.preventDefault();
    if (!area.trim()) return;
    setLoading(true);
    setError("");
    try {
      const r = await scanArea(area.trim(), keys);
      const listings = r.sale.map((x) => fromRentCast(x as Record<string, unknown>));
      const rentals = r.rental.map((x) => fromRentCast(x as Record<string, unknown>, true));
      keep({ label: area.trim(), source: "rentcast", at: r.fetchedAt, listings, rentals });
      setPrefs((p) => ({ ...p, search: { ...p.search, area: area.trim() } }));
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setLoading(false);
    }
  }

  async function importCsv(file: File) {
    setError("");
    try {
      const parsed = fromRedfinCsv(await file.text());
      if (!parsed.length) throw new Error("No active listings found in that file.");
      const { listings, memory } = mergePriceMemory(parsed, store.get<PriceMemory>("uw:priceMemory", {}));
      store.set("uw:priceMemory", memory);
      // Keep rental comps from an earlier RentCast scan of the same area if there is one.
      const rentals = scan?.source === "rentcast" ? scan.rentals : [];
      keep({ label: file.name.replace(/\.csv$/i, ""), source: "redfin", at: new Date().toISOString(), listings, rentals });
    } catch (err) {
      setError(String((err as Error).message || err));
    }
  }

  const screened = useMemo(() => (scan ? screenAll(scan.listings, scan.rentals, prefs, market) : null), [scan, prefs, market]);

  const visible = useMemo(() => {
    if (!screened) return [];
    const shown = screened.results.filter((r) => {
      const match = r.verdict === "works" || r.verdict === "stretch";
      switch (filter) {
        case "matches": return match;
        case "works": return r.verdict === "works";
        case "stretch": return r.verdict === "stretch";
        case "distress": return match && r.signals.some((s) => s.kind === "distress");
        case "creative": return match && !!r.best?.creative;
        case "all": return true;
      }
    });
    const by: Record<Sort, (a: Screened, b: Screened) => number> = {
      fit: (a, b) => b.score - a.score,
      cashflow: (a, b) => (b.best?.atMax?.cashFlow ?? -1e9) - (a.best?.atMax?.cashFlow ?? -1e9),
      dom: (a, b) => (b.listing.daysOnMarket ?? 0) - (a.listing.daysOnMarket ?? 0),
      drop: (a, b) => priceDrops(b.listing).totalPct - priceDrops(a.listing).totalPct,
      price: (a, b) => a.listing.price - b.listing.price,
    };
    return [...shown].sort(by[sort]);
  }, [screened, filter, sort]);

  const funds = deployable(prefs);
  const hiddenCount = screened ? screened.summary.total - screened.summary.works - screened.summary.stretch : 0;

  return (
    <div className="finder">
      <section className="card finder-bar">
        <form className="finder-search" onSubmit={runScan}>
          <input id="finder-area" value={area} onChange={(e) => setArea(e.target.value)} placeholder='Zip code or "City, ST"' aria-label="Area to scan" disabled={hosted} />
          <button type="submit" disabled={loading || hosted}>{loading ? "Scanning…" : "Scan listings"}</button>
        </form>
        <div className="finder-alt">
          <button className="ghost" onClick={() => fileRef.current?.click()}>Import Redfin CSV</button>
          <button className="ghost" onClick={() => keep({ label: "Sample market", source: "sample", at: new Date().toISOString(), ...sampleMarket() })}>Try sample market</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
        </div>
        <p className="muted small">
          Screening with {money(funds.total)} to deploy{funds.heloc ? ` (incl. ${money(funds.heloc)} HELOC)` : ""}, {money(prefs.targets.minCashFlow)}/door minimum, {prefs.stretchPct}% negotiation room.
          {hosted
            ? " Live scans need the installed app. Here, import a Redfin CSV: run a search on redfin.com, scroll to the bottom of the list and tap “Download All”."
            : " A scan uses 2 RentCast calls and is reused for 24 hours."}
        </p>
        {error && <div className="banner bad">{error}</div>}
      </section>

      {!scan && (
        <section className="card finder-empty">
          <h3>Find listings you could actually buy</h3>
          <p>Scan a zip code or import a Redfin search. Every listing gets a quick underwrite with rent from nearby rentals, your money and your loan options. You'll see only the ones that cash flow at asking or within your negotiation room.</p>
        </section>
      )}

      {scan && screened && (
        <>
          <section className="finder-summary">
            <div>
              <b>{scan.label}</b>
              {scan.source === "sample" && <span className="chip chip-default">Sample data</span>}
              <span className="muted small"> · {screened.summary.total} listings · {scan.rentals.length} rentals for comps · {scan.source === "redfin" ? "Redfin import" : scan.source === "rentcast" ? "RentCast" : "made-up"} · {new Date(scan.at).toLocaleDateString()}</span>
            </div>
            <div className="finder-counts">
              <span className="count good">{screened.summary.works} work at asking</span>
              <span className="count ok">{screened.summary.stretch} with up to {prefs.stretchPct}% off</span>
              <button className="count muted" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden}>{hiddenCount} hidden {showHidden ? "▾" : "▸"}</button>
            </div>
            {showHidden && (
              <ul className="hidden-reasons">
                {screened.summary.hidden.map((h) => <li key={h.reason}><span>{h.reason}</span><b>{h.count}</b></li>)}
                <li><button className="link" onClick={() => setFilter("all")}>Show everything</button></li>
              </ul>
            )}
            {scan.source === "redfin" && !scan.rentals.length && (
              <p className="banner warn">No rental comps in a Redfin import, so rent is estimated at ${prefs.rentPerSqft.toFixed(2)}/sqft (change it in My buy box). Scan the same area once with RentCast for real rent comps.</p>
            )}
          </section>

          <div className="finder-controls">
            <div className="chips" role="tablist">
              {FILTERS.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? "active" : ""} onClick={() => setFilter(id)}>{label}</button>
              ))}
            </div>
            <label className="sort">
              Sort
              <select id="finder-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="fit">Best fit</option>
                <option value="cashflow">Cash flow</option>
                <option value="drop">Biggest price cut</option>
                <option value="dom">Longest listed</option>
                <option value="price">Lowest price</option>
              </select>
            </label>
          </div>

          {visible.length === 0 ? (
            <section className="card finder-empty">
              <h3>Nothing fits yet</h3>
              <p>
                No listing here works with your money and targets{filter !== "matches" ? " under this filter" : ""}. Try more negotiation room, a HELOC or creative deals in My buy box, a lower cash-flow target, or another area.
                The hidden list shows what's holding each one back.
              </p>
            </section>
          ) : (
            <div className="listing-list">
              {visible.map((s) => <ListingCard key={s.listing.id} s={s} open={open === s.listing.id} onToggle={() => setOpen(open === s.listing.id ? null : s.listing.id)} onOpen={onOpen} prefs={prefs} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ListingCard({ s, open, onToggle, onOpen, prefs }: { s: Screened; open: boolean; onToggle: () => void; onOpen: (s: Screened, f: StrategyFit) => void; prefs: Prefs }) {
  const l = s.listing;
  const b = s.best;
  const snap = b ? (s.verdict === "works" ? b.atAsking : b.atMax) : null;
  const badge = s.verdict === "works" ? ["good", "Works at asking"] : s.verdict === "stretch" ? ["ok", `Needs ${Math.ceil(s.discountPct)}% off`] : s.verdict === "excluded" ? ["muted", "Excluded"] : ["bad", "Doesn't work"];
  return (
    <article className={`listing card v-${s.verdict} ${open ? "open" : ""}`}>
      <button className="listing-main" onClick={onToggle} aria-expanded={open}>
        <div className="listing-top">
          <span className={`verdict ${badge[0]}`}>{badge[1]}</span>
          <span className="listing-price">{money(l.price)}</span>
        </div>
        <div className="listing-addr">{l.address}</div>
        <div className="listing-facts">
          {[l.propertyType, l.beds != null ? `${l.beds} bd` : null, l.baths != null ? `${l.baths} ba` : null, l.sqft ? `${l.sqft.toLocaleString()} sqft` : null, l.yearBuilt ? `built ${l.yearBuilt}` : null, l.daysOnMarket != null ? `${l.daysOnMarket} days` : null].filter(Boolean).join(" · ")}
        </div>
        {b && snap && (s.verdict === "works" || s.verdict === "stretch") ? (
          <div className="listing-plan">
            {s.verdict === "stretch" ? <>Offer ≤ <b>{money(b.maxOffer!)}</b> · </> : null}
            <b>{b.label}</b>
            {snap.helocDraw > 0 ? ` + ${money(snap.helocDraw)} HELOC` : ""} · {money(snap.ownCash)} your cash · <span className="good">{money(snap.cashFlow)}/mo</span>
            {b.creative && <span className="chip chip-ai">creative</span>}
          </div>
        ) : (
          <div className="listing-plan muted">{s.excluded ?? s.reason}</div>
        )}
        {s.signals.length > 0 && (
          <div className="signals">
            {s.signals.map((g) => <span key={g.label} className={`sig sig-${g.kind}`} title={g.detail}>{g.label}</span>)}
          </div>
        )}
      </button>

      {open && (
        <div className="listing-detail">
          <div className="ld-rent">
            Rent estimate <b>{money(s.rent.perUnit)}/unit</b>{(l.units ?? 1) > 1 ? ` × ${l.units}` : ""} · {s.rent.source}
          </div>
          {s.fits.length > 0 && (
            <div className="table-scroll">
              <table className="plain ld-fits">
                <thead><tr><th>How you'd buy it</th><th>Max offer</th><th>Your cash</th><th>HELOC</th><th>Cash flow</th><th></th></tr></thead>
                <tbody>
                  {[...s.fits].sort((x, y) => (y.maxOffer ?? 0) - (x.maxOffer ?? 0)).map((f) => {
                    const at = f.maxOffer && f.maxOffer >= l.price ? f.atAsking : f.atMax;
                    return (
                      <tr key={f.structure} className={f === s.best ? "best" : ""}>
                        <td>
                          {f.label}
                          {f.assumption && <div className="muted small">{f.assumption}</div>}
                          {!f.maxOffer && <div className="small bad">{f.atAsking.blocker}</div>}
                        </td>
                        <td>{f.maxOffer ? `${money(f.maxOffer)}${f.maxOffer >= l.price ? "" : ` (−${(((l.price - f.maxOffer) / l.price) * 100).toFixed(0)}%)`}` : "—"}</td>
                        <td>{at ? money(at.ownCash) : "—"}</td>
                        <td>{at && at.helocDraw ? money(at.helocDraw) : "—"}</td>
                        <td>{at ? `${money(at.cashFlow)}/mo` : "—"}</td>
                        <td><button className="link" onClick={() => onOpen(s, f)}>Underwrite →</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {s.signals.length > 0 && (
            <ul className="ld-signals">
              {s.signals.map((g) => <li key={g.label}><span className={`sig sig-${g.kind}`}>{g.label}</span> {g.detail}</li>)}
            </ul>
          )}
          <div className="ld-actions">
            {b && <button className="primary" onClick={() => onOpen(s, b)}>Full underwrite: {b.label}</button>}
            {l.url && <a href={l.url} target="_blank" rel="noreferrer">View listing ↗</a>}
            <a href={`https://www.zillow.com/homes/${encodeURIComponent(l.address)}_rb/`} target="_blank" rel="noreferrer">Zillow ↗</a>
          </div>
          <p className="muted small">
            Quick screen: rent from comps, {l.state ?? "state"} average tax and insurance, management and reserves by building age, today's rates{prefs.heloc.enabled ? `, HELOC at ${prefs.heloc.ratePct}%` : ""}. Open the full underwrite to check each number and its source.
          </p>
        </div>
      )}
    </article>
  );
}
