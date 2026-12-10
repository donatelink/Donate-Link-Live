// One place that decides how a donation's amount is shown.
//
// donations.amount is always the USD value (campaign goals, splits and Stripe all
// work in USD). A crypto donation was paid in POL or ETH, so we show that coin
// first and the USD value second. Testnet coins have no market price, so a fixed
// demo rate converts between the two; mainnet would read a live Chainlink feed.
export const POL_USD_RATE = 0.4;
export const ETH_USD_RATE = 2000;

// The two on-chain rails. Keys match donations.payment_method.
export const COINS = {
  polygon: { symbol: "POL", rate: POL_USD_RATE, digits: 4, name: "Polygon" },
  ethereum: { symbol: "ETH", rate: ETH_USD_RATE, digits: 6, name: "Ethereum" },
};

// Ethereum is offered only once its Sepolia contract address is configured.
const ETHEREUM_READY = Boolean(process.env.NEXT_PUBLIC_SEPOLIA_CONTRACT_ADDRESS);

export function usdToCoin(usd, key) {
  return Number(usd) / COINS[key].rate;
}

export function coinToUsd(coin, key) {
  return Number(coin) * COINS[key].rate;
}

export function usdToPol(usd) {
  return usdToCoin(usd, "polygon");
}

export function polToUsd(pol) {
  return coinToUsd(pol, "polygon");
}

export function isPolygon(d) {
  return d?.payment_method === "polygon" || d?.chain === "polygon-amoy";
}

export function isEthereum(d) {
  return d?.payment_method === "ethereum" || d?.chain === "sepolia";
}

// "polygon" | "ethereum" for a crypto donation, null for a card donation.
export function chainOf(d) {
  if (isEthereum(d)) return "ethereum";
  if (isPolygon(d)) return "polygon";
  return null;
}

// A crypto payment that never reached the chain. It never happened, so it is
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

export function fmtCoin(amount, key) {
  const c = COINS[key];
  return `${trim(amount, c.digits)} ${c.symbol}`;
}

export function fmtPol(pol) {
  return fmtCoin(pol, "polygon");
}

export function fmtEth(eth) {
  return fmtCoin(eth, "ethereum");
}

export function fmtUsd(usd) {
  const v = Number(usd) || 0;
  if (v > 0 && v < 0.01) return `$${trim(v, 4)}`;
  return `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

// { main: "0.025 POL", sub: "≈ $0.01" } for crypto, { main: "$10", sub: null } for card.
export function donationAmount(d) {
  const key = chainOf(d);
  if (key) {
    return { main: fmtCoin(usdToCoin(d.amount, key), key), sub: `≈ ${fmtUsd(d.amount)}` };
  }
  return { main: fmtUsd(d.amount), sub: null };
}

// Card money, POL and ETH are kept apart, because adding them together is meaningless.
export function splitTotals(list) {
  let usd = 0;
  let pol = 0;
  let eth = 0;
  for (const d of list || []) {
    if (!isReceived(d)) continue;
    const key = chainOf(d);
    if (key === "polygon") pol += usdToCoin(d.amount, key);
    else if (key === "ethereum") eth += usdToCoin(d.amount, key);
    else usd += Number(d.amount) || 0;
  }
  return { usd, pol, eth };
}

// "0.025 POL + 0.001 ETH", only the coins that have something; "" when none.
export function fmtCryptoTotals(t) {
  const parts = [];
  if (t?.pol > 0) parts.push(fmtPol(t.pol));
  if (t?.eth > 0) parts.push(fmtEth(t.eth));
  return parts.join(" + ");
}

// Which payment methods an NGO has actually set up. One wallet address works on
// both Polygon and Ethereum, because both are EVM chains.
export function ngoMethods(ngo) {
  const methods = [];
  if (ngo?.wallet_address) {
    methods.push("polygon");
    if (ETHEREUM_READY) methods.push("ethereum");
  }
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

// A total card's body: card money, POL and ETH each on their own line, since
// they are different currencies and cannot be added together.
export function TotalsRows({ totals }) {
  const rows = [
    { label: "Card", value: fmtUsd(totals?.usd) },
    { label: "Polygon", value: fmtPol(totals?.pol || 0), usd: coinToUsd(totals?.pol || 0, "polygon") },
    { label: "Ethereum", value: fmtEth(totals?.eth || 0), usd: coinToUsd(totals?.eth || 0, "ethereum") },
  ];
  return (
    <dl className="mt-2 space-y-1">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3">
          <dt className="text-xs text-zinc-500">{r.label}</dt>
          <dd className="text-right tabular-nums">
            <span className="text-base font-bold text-zinc-900 sm:text-lg">{r.value}</span>
            {r.usd !== undefined && (
              <span className="ml-1.5 text-xs font-normal text-zinc-500">≈ {fmtUsd(r.usd)}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
