import { chainOf, coinToUsd, fmtEth, fmtPol, fmtUsd, isReceived, splitTotals } from "@/utils/amount";

const iconProps = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

const METHODS = [
  {
    key: "card",
    name: "Card",
    via: "Stripe",
    tile: "bg-emerald-50 text-emerald-600",
    icon: (
      <svg {...iconProps}>
        <rect x="2" y="5" width="20" height="14" rx="2.5" />
        <path d="M2 10h20M6 15h4" />
      </svg>
    ),
    value: (t) => fmtUsd(t.usd),
  },
  {
    key: "polygon",
    name: "Polygon",
    via: "POL",
    tile: "bg-violet-50 text-violet-600",
    icon: (
      <svg {...iconProps}>
        <path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z" />
        <path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z" />
      </svg>
    ),
    value: (t) => fmtPol(t.pol),
    usd: (t) => coinToUsd(t.pol, "polygon"),
  },
  {
    key: "ethereum",
    name: "Ethereum",
    via: "ETH",
    tile: "bg-sky-50 text-sky-600",
    icon: (
      <svg {...iconProps}>
        <path d="M12 2l6.5 10L12 16l-6.5-4z" />
        <path d="M5.5 15L12 22l6.5-7" />
      </svg>
    ),
    value: (t) => fmtEth(t.eth),
    usd: (t) => coinToUsd(t.eth, "ethereum"),
  },
];

// One card per payment type: they are different currencies, so each has its own
// total, with this month's share underneath.
export default function PaymentCards({ donations, monthDonations, monthLabel }) {
  const all = splitTotals(donations);
  const month = splitTotals(monthDonations);

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {METHODS.map((m) => {
        const count = donations.filter((d) => isReceived(d) && (chainOf(d) || "card") === m.key).length;
        return (
          <div key={m.key} className="rounded-2xl border border-zinc-200 bg-white p-5">
            <div className="flex items-center gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${m.tile}`}>
                {m.icon}
              </span>
              <div>
                <div className="text-sm font-semibold text-zinc-900">{m.name}</div>
                <div className="text-xs text-zinc-500">{m.via}</div>
              </div>
              <span className="ml-auto text-xs text-zinc-500">
                {count} donation{count === 1 ? "" : "s"}
              </span>
            </div>
            <div className="mt-5 flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-bold tracking-tight text-zinc-900">{m.value(all)}</span>
              {m.usd && <span className="text-sm text-zinc-500">≈ {fmtUsd(m.usd(all))}</span>}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 text-sm">
              <span className="text-zinc-500">{monthLabel}</span>
              <span className="font-semibold text-zinc-900">{m.value(month)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
