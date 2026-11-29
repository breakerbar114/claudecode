import { Slider, Toggle } from "./Slider";
import { Prefs, deployable } from "../lib/prefs";
import { money } from "../lib/model";

const TYPES = ["Single Family", "Multi-Family", "Townhouse", "Condo"];

/** Rough price ceiling your cash covers for each loan type you qualify for (down + points + 3% closing). */
function reach(p: Prefs): { label: string; price: number }[] {
  const { total } = deployable(p);
  const out: { label: string; price: number }[] = [];
  if (p.loans.conventional) out.push({ label: "Conventional, 25% down", price: total / (0.25 + 0.03) });
  if (p.loans.dscr) out.push({ label: "DSCR, 20% down + 1.5 pts", price: total / (0.2 + 0.012 + 0.03) });
  if (p.loans.fha) out.push({ label: "FHA, 3.5% down (live in it)", price: total / (0.035 + 0.03) });
  if (p.creative.sellerFinance) out.push({ label: "Seller finance, 10% down", price: total / (0.1 + 0.03) });
  return out.map((o) => ({ ...o, price: Math.floor(o.price / 1000) * 1000 }));
}

export function BuyBox({ prefs, setPrefs }: { prefs: Prefs; setPrefs: (f: (p: Prefs) => Prefs) => void }) {
  const set = <K extends keyof Prefs>(k: K) => (v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));
  const sub = <K extends "heloc" | "hardMoney" | "loans" | "creative" | "targets" | "search">(k: K) =>
    (field: keyof Prefs[K]) => (v: unknown) => setPrefs((p) => ({ ...p, [k]: { ...p[k], [field]: v } }));
  const funds = deployable(prefs);
  const heloc = sub("heloc"), hm = sub("hardMoney"), loans = sub("loans"), cr = sub("creative"), tg = sub("targets"), search = sub("search");

  return (
    <div className="buybox">
      <section className="card bb-summary">
        <div className="hero-label">What you can bring</div>
        <div className="bb-total">{money(funds.total)}</div>
        <p className="muted">
          {money(funds.own)} of your cash (keeping {money(prefs.reserve)} in reserve){funds.heloc ? ` + ${money(funds.heloc)} of HELOC room` : ""}.
          {prefs.hardMoney.enabled ? " Hard money for value-add deals." : ""}
        </p>
        {reach(prefs).length > 0 && (
          <table className="plain bb-reach">
            <tbody>
              {reach(prefs).map((r) => (
                <tr key={r.label}><td>{r.label}</td><td>up to ~{money(r.price)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small">
          Cash only sets the ceiling. The deal finder also needs the rent to cover your {money(prefs.targets.minCashFlow)}/door target, so most matches land well below these prices.
          Listings up to {prefs.stretchPct}% above what works still show, as negotiation candidates.
        </p>
      </section>

      <div className="bb-grid">
        <section className="card bb-sec">
          <h3>Your money</h3>
          <Slider label="Cash on hand for a deal" unit="$" value={prefs.cash} min={0} max={500000} step={1000} onChange={set("cash")} hint="Down payment, closing costs, points and rehab" />
          <Slider label="Keep in reserve" unit="$" value={prefs.reserve} min={0} max={100000} step={1000} onChange={set("reserve")} hint="Cash you won't spend: covers repairs and vacancies after closing" />
        </section>

        <section className="card bb-sec">
          <h3>HELOC</h3>
          <Toggle label="I have a HELOC I'd use for down payments" value={prefs.heloc.enabled} onChange={heloc("enabled")} />
          {prefs.heloc.enabled && (
            <>
              <Slider label="Available on the line" unit="$" value={prefs.heloc.limit} min={0} max={500000} step={1000} onChange={heloc("limit")} />
              <Slider label="HELOC rate" unit="%" value={prefs.heloc.ratePct} min={4} max={14} step={0.125} onChange={heloc("ratePct")} />
              <p className="muted small">Your cash goes in first; the HELOC covers the rest. Its interest-only payment counts against the deal's cash flow.</p>
            </>
          )}
        </section>

        <section className="card bb-sec">
          <h3>Hard money</h3>
          <Toggle label="I can use hard money (value-add / BRRRR)" value={prefs.hardMoney.enabled} onChange={hm("enabled")} />
          {prefs.hardMoney.enabled && (
            <>
              <Slider label="Lender funds (% of price + rehab)" unit="%" value={prefs.hardMoney.ltcPct} min={50} max={100} step={1} onChange={hm("ltcPct")} />
              <Slider label="Rate" unit="%" value={prefs.hardMoney.ratePct} min={8} max={18} step={0.25} onChange={hm("ratePct")} />
              <Slider label="Points" unit="%" value={prefs.hardMoney.pointsPct} min={0} max={5} step={0.25} onChange={hm("pointsPct")} />
              <p className="muted small">Only tried on listings that look like value-add: distressed sales or priced well below the area's $/sqft.</p>
            </>
          )}
        </section>

        <section className="card bb-sec">
          <h3>Loans you can get</h3>
          <Toggle label="Conventional investor loan (fewer than 10 financed homes)" value={prefs.loans.conventional} onChange={loans("conventional")} />
          <Toggle label="DSCR loan" value={prefs.loans.dscr} onChange={loans("dscr")} />
          <Toggle label="FHA: I'd live in one unit for a year" value={prefs.loans.fha} onChange={loans("fha")} />
          <h4>Creative deals I'd pitch</h4>
          <Toggle label="Seller financing" value={prefs.creative.sellerFinance} onChange={cr("sellerFinance")} />
          <Toggle label="Subject-to + seller carry" value={prefs.creative.subto} onChange={cr("subto")} />
          <Toggle label="Morby method" value={prefs.creative.morby} onChange={cr("morby")} />
          <p className="muted small">Creative structures are only tried on listings with a motivated seller (price cuts, long time listed, distressed sale).</p>
        </section>

        <section className="card bb-sec">
          <h3>What a deal has to do</h3>
          <Slider label="Min cash flow / door / mo" unit="$" value={prefs.targets.minCashFlow} min={0} max={1000} step={25} onChange={tg("minCashFlow")} hint="After every expense, reserve and loan payment, including the HELOC" />
          <Toggle label={`Require DSCR ≥ ${prefs.targets.minDscr}`} value={prefs.targets.useDscr} onChange={tg("useDscr")} />
          {prefs.targets.useDscr && <Slider label="Min DSCR" unit="x" value={prefs.targets.minDscr} min={1} max={2} step={0.05} onChange={tg("minDscr")} />}
          <Toggle label="Cash return must beat inflation" value={prefs.targets.beatInflation} onChange={tg("beatInflation")} />
          <Toggle label={`Require cash-on-cash ≥ ${prefs.targets.minCoc}%`} value={prefs.targets.useCoc} onChange={tg("useCoc")} />
          {prefs.targets.useCoc && <Slider label="Min cash-on-cash" unit="%" value={prefs.targets.minCoc} min={0} max={25} step={0.5} onChange={tg("minCoc")} />}
        </section>

        <section className="card bb-sec">
          <h3>Negotiation room</h3>
          <Slider label="Show listings this far above what works" unit="%" value={prefs.stretchPct} min={0} max={35} step={1} onChange={set("stretchPct")} />
          <p className="muted small">
            At {prefs.stretchPct}%, a $200,000 listing still shows if it works at {money(200000 * (1 - prefs.stretchPct / 100))} or more. Price cuts and long days on market
            make a bigger discount more realistic; both are flagged on each listing.
          </p>
        </section>

        <section className="card bb-sec">
          <h3>Where and what</h3>
          <label className="field">
            Default area
            <input id="bb-area" value={prefs.search.area} placeholder='Zip code or "City, ST"' onChange={(e) => search("area")(e.target.value)} />
          </label>
          <Slider label="Min bedrooms" unit="" value={prefs.search.minBeds} min={0} max={5} step={1} onChange={search("minBeds")} />
          <Slider label="Price ceiling (0 = let your money decide)" unit="$" value={prefs.search.maxPrice} min={0} max={1000000} step={5000} onChange={search("maxPrice")} />
          <div className="bb-types">
            {TYPES.map((t) => (
              <Toggle
                key={t}
                label={t}
                value={prefs.search.types.includes(t)}
                onChange={(on) => search("types")(on ? [...prefs.search.types, t] : prefs.search.types.filter((x) => x !== t))}
              />
            ))}
          </div>
          <Slider label="Fallback rent, $ per sqft (no comps)" unit="" value={prefs.rentPerSqft} min={0.5} max={3} step={0.05} onChange={set("rentPerSqft")} hint="Only used when there are no rental comps nearby" />
        </section>
      </div>
    </div>
  );
}
