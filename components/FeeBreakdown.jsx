import { COINS, POL_USD_RATE, fmtCoin, fmtUsd, usdToCoin, usdToPol } from "@/utils/amount";

// The demo rate lives in utils/amount.js; re-exported for older imports.
export { POL_USD_RATE, usdToPol };
export const IS_TESTNET = true;

// Rough gas cost of a donate() call, in the chain's own coin. Amoy gas is
// effectively free; Sepolia gas is small but real.
const ESTIMATED_GAS = { polygon: 0.005, ethereum: 0.0005 };

const PAYMENT_FEES = {
  stripe: { label: "Card (Stripe)", percent: 0.029, flat: 0.3, network: "Stripe → NGO account", onchain: false },
  polygon: { label: "POL on Polygon Amoy", percent: 0, flat: 0, network: "Polygon Amoy", onchain: true },
  ethereum: { label: "ETH on Ethereum Sepolia", percent: 0, flat: 0, network: "Ethereum Sepolia", onchain: true },
};

// The donor pays the card processing fee on top of the donation, so the NGO
// receives the full donation. Stripe takes its fee from the whole charge, so the
// total is grossed up: total = (donation + flat) / (1 - percent), rounded up to
// the cent so the fee always covers what Stripe takes.
export function calculateFees(amount, method) {
  const f = PAYMENT_FEES[method];
  const total = f.percent || f.flat ? Math.ceil(((amount + f.flat) / (1 - f.percent)) * 100) / 100 : amount;
  const processing = Math.round((total - amount) * 100) / 100;
  const amountCoin = f.onchain ? usdToCoin(amount, method) : null;
  return {
    processing,
    total,
    ngoReceives: amount,
    network: f.network,
    label: f.label,
    onchain: f.onchain,
    amountCoin,
    amountPol: method === "polygon" ? amountCoin : null,
    gas: f.onchain ? ESTIMATED_GAS[method] : null,
  };
}

export default function FeeBreakdown({ amount, method }) {
  if (!amount || amount <= 0) return null;
  const { processing, total, ngoReceives, network, label, onchain, amountCoin, gas } = calculateFees(
    amount,
    method
  );
  const coin = onchain ? COINS[method] : null;

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-base">🕌</span>
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
          Transparent Fees (Ujrah)
        </p>
      </div>
      <dl className="space-y-2 text-sm">
        {onchain ? (
          <>
            <Row label="Donation amount" value={fmtCoin(amountCoin, method)} />
            <Row label="Value in USD" value={`≈ ${fmtUsd(amount)}`} muted />
            <Row label="Estimated gas" value={`~${gas} ${coin.symbol}`} muted />
            <Row label="Platform fee" value={`0 ${coin.symbol}`} muted />
            <Row label="Network" value={network} muted />
            <div className="border-t border-emerald-200 pt-2">
              <Row label="NGO receives" value={`${fmtCoin(amountCoin, method)} (100%)`} bold />
            </div>
          </>
        ) : (
          <>
            <Row label="Donation amount" value={`$${amount.toFixed(2)}`} />
            <Row
              label={`Card fee (${label}), paid by you`}
              value={`+${processing.toFixed(2)}`}
              muted
            />
            <Row label="Platform fee" value="$0.00" muted />
            <Row label="Settlement" value={network} muted />
            <div className="border-t border-emerald-200 pt-2">
              <Row label="You pay" value={`${total.toFixed(2)}`} bold />
              <Row label="NGO receives" value={`${ngoReceives.toFixed(2)} (100%)`} bold />
            </div>
          </>
        )}
      </dl>
      {onchain ? (
        <p className="mt-3 text-xs text-emerald-700">
          The smart contract takes no cut — the full amount goes straight to the NGO&apos;s wallet, and
          the transaction is publicly verifiable.
          {IS_TESTNET && (
            <>
              {" "}
              Testnet demo at a fixed rate of ${coin.rate.toLocaleString("en-US", { minimumFractionDigits: 2 })}/
              {coin.symbol}; testnet {coin.symbol} has no real value.
            </>
          )}
        </p>
      ) : (
        <p className="mt-3 text-xs text-emerald-700">
          All fees disclosed upfront per Shariah Ujrah principle. No hidden charges, no Riba. You pay
          your donation plus Stripe&apos;s card fee (2.9% + $0.30), so the NGO receives 100% of
          your donation, and DonateLink takes no commission.
        </p>
      )}
    </div>
  );
}

function Row({ label, value, muted, bold }) {
  return (
    <div className="flex items-center justify-between">
      <dt className={`${muted ? "text-zinc-500" : "text-zinc-700"} ${bold ? "font-semibold text-zinc-900" : ""}`}>
        {label}
      </dt>
      <dd className={`tabular-nums ${bold ? "font-bold text-zinc-900" : "text-zinc-900"}`}>
        {value}
      </dd>
    </div>
  );
}
