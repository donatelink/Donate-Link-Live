// One place that decides how a donation's amount is shown.
//
// donations.amount is always the USD value (campaign goals, splits and Stripe all
// work in USD). A Polygon donation was paid in POL, so we show POL first and the
// USD value second. Amoy POL has no market price, so a fixed demo rate converts
// between the two; mainnet would read a live Chainlink POL/USD feed instead.
export const POL_USD_RATE = 0.4;

export function usdToPol(usd) {
  return Number(usd) / POL_USD_RATE;
}

export function polToUsd(pol) {
  return Number(pol) * POL_USD_RATE;
}

export function isPolygon(d) {
  return d?.payment_method === "polygon" || d?.chain === "polygon-amoy";
}

// A Polygon payment that never reached the chain. It never happened, so it is
// hidden from lists and left out of totals.
export function isFailed(d) {
  return d?.onchain_status === "failed";
}

// Money that actually arrived: Stage 2 (Confirmed) or later.
export function isReceived(d) {
  return !isFailed(d) && Number(d?.stage) >= 2;
}

function trim(n, digits) {
  return String(Number(Number(n).toFixed(digits)));
}

export function fmtPol(pol) {
  return `${trim(pol, 4)} POL`;
}

export function fmtUsd(usd) {
  const v = Number(usd) || 0;
  if (v > 0 && v < 0.01) return `$${trim(v, 4)}`;
  return `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

// { main: "0.025 POL", sub: "≈ $0.01" } for Polygon, { main: "$10", sub: null } for card.
export function donationAmount(d) {
  if (isPolygon(d)) {
    return { main: fmtPol(usdToPol(d.amount)), sub: `≈ ${fmtUsd(d.amount)}` };
  }
  return { main: fmtUsd(d.amount), sub: null };
}

// Card money and POL are kept apart, because adding them together is meaningless.
export function splitTotals(list) {
  let usd = 0;
  let pol = 0;
  for (const d of list || []) {
    if (!isReceived(d)) continue;
    if (isPolygon(d)) pol += usdToPol(d.amount);
    else usd += Number(d.amount) || 0;
  }
  return { usd, pol };
}

// Which payment methods an NGO has actually set up.
export function ngoMethods(ngo) {
  const methods = [];
  if (ngo?.wallet_address) methods.push("polygon");
  if (ngo?.stripe_charges_enabled) methods.push("stripe");
  return methods;
}

export function acceptsDonations(ngo) {
  return ngoMethods(ngo).length > 0;
}

// Small two-line amount: main value, with the USD equivalent under it.
export function AmountText({ donation, className = "font-semibold text-zinc-900", align = "left" }) {
  const { main, sub } = donationAmount(donation);
  return (
    <div className={align === "right" ? "text-right" : ""}>
      <div className={className}>{main}</div>
      {sub && <div className="text-xs font-normal text-zinc-500">{sub}</div>}
    </div>
  );
}
