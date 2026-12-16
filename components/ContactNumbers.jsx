// Beneficiary contact numbers the NGO sends with a Stage 4/5 proof.
// The first number is required, the rest are optional. Digits only:
// 11 (03001234567), 12 (923001234567) or 14 (00923001234567).
// The database repeats the length check — see supabase/beneficiary_contacts.sql.
const ALLOWED_LENGTHS = [11, 12, 14];
const MAX_DIGITS = 14;
const MAX_NUMBERS = 5;

const isValid = (n) => ALLOWED_LENGTHS.includes(n.length);

export const filledContacts = (numbers) => numbers.filter(Boolean);

export function validateContacts(numbers) {
  if (!numbers[0]) return "Enter at least one beneficiary contact number.";
  const filled = filledContacts(numbers);
  const bad = filled.find((n) => !isValid(n));
  if (bad) return `Contact number ${bad} must be 11, 12 or 14 digits.`;
  if (new Set(filled).size !== filled.length) return "The same contact number is entered twice.";
  return null;
}

export default function ContactNumbers({ numbers, setNumbers }) {
  function update(i, raw) {
    const digits = raw.replace(/\D/g, "").slice(0, MAX_DIGITS);
    setNumbers(numbers.map((n, j) => (j === i ? digits : n)));
  }

  return (
    <div>
      <label htmlFor="contact-0" className="block text-sm font-medium text-zinc-700">
        Beneficiary contact number <span className="text-red-500">* required</span>
      </label>
      <div className="mt-1 space-y-2">
        {numbers.map((n, i) => (
          <div key={i}>
            <div className="flex gap-2">
              <input
                id={`contact-${i}`}
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                maxLength={MAX_DIGITS}
                value={n}
                onChange={(e) => update(i, e.target.value)}
                placeholder={i === 0 ? "03001234567" : "Another number (optional)"}
                aria-label={`Beneficiary contact number ${i + 1}`}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-black focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
              {i > 0 && (
                <button
                  type="button"
                  onClick={() => setNumbers(numbers.filter((_, j) => j !== i))}
                  aria-label={`Remove contact number ${i + 1}`}
                  className="shrink-0 rounded-lg border border-zinc-300 px-3 text-zinc-500 hover:border-red-300 hover:text-red-600"
                >
                  ✕
                </button>
              )}
            </div>
            {n && !isValid(n) && (
              <p className="mt-1 text-xs text-red-600">{n.length} digits — must be 11, 12 or 14.</p>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {numbers.length < MAX_NUMBERS ? (
          <button
            type="button"
            onClick={() => setNumbers([...numbers, ""])}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
          >
            + Add another number (optional)
          </button>
        ) : (
          <span />
        )}
        <span className="text-xs text-zinc-500">The donor will see this.</span>
      </div>
    </div>
  );
}
