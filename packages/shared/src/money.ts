/**
 * Reading prices out of page text, exactly.
 *
 * "$29" is the same price as "$ 29" and "$29.00", and a different one from
 * "$290", "$29.99", "C$29" and "$29k". Values are compared as decimal
 * strings, never as floating point numbers.
 */

export interface Money {
  /** The currency as an ISO-like code; "$" when only a plain dollar sign was written. */
  currency: string;
  /** Decimal value with two decimals, e.g. "1299.00". Ends in k, m or b for "$29k". */
  value: string;
  /** Exactly as written on the page. */
  raw: string;
  start: number;
  end: number;
}

/** Longest first, so "US$" is never read as "$". */
const SYMBOLS: readonly [string, string][] = [
  ["US$", "USD"],
  ["CA$", "CAD"],
  ["AU$", "AUD"],
  ["NZ$", "NZD"],
  ["HK$", "HKD"],
  ["MX$", "MXN"],
  ["C$", "CAD"],
  ["A$", "AUD"],
  ["S$", "SGD"],
  ["R$", "BRL"],
  ["Rs.", "INR"],
  ["Rs", "INR"],
  ["zł", "PLN"],
  ["kr", "KR"],
  ["$", "$"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["¥", "JPY"],
  ["₹", "INR"],
  ["₩", "KRW"],
  ["₺", "TRY"],
  ["₽", "RUB"],
  ["₫", "VND"],
  ["₪", "ILS"],
  ["₱", "PHP"],
  ["฿", "THB"],
  ["₦", "NGN"],
];

const CODES = [
  "USD", "EUR", "GBP", "CAD", "AUD", "NZD", "INR", "JPY", "CNY", "KRW", "SGD", "HKD", "CHF", "SEK", "NOK", "DKK",
  "PLN", "CZK", "HUF", "BRL", "MXN", "ZAR", "TRY", "ILS", "AED", "SAR", "THB", "PHP", "IDR", "MYR", "VND", "NGN",
] as const;

/** Currencies whose thousands are commonly split with a space ("1 299 €"). */
const SPACE_GROUPED = new Set(["EUR", "PLN", "RUB", "SEK", "NOK", "DKK", "KR", "CHF", "CZK", "HUF", "ZAR"]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SYMBOL_SOURCE = SYMBOLS.map(([s]) => escape(s)).join("|");
const CODE_SOURCE = CODES.join("|");
// Codes are matched in capitals only: "$29 Try it" is not Turkish lira.
// Grouped with , . ' or a space (each group 2 or 3 digits, the last always 3), or plain; then up to 2 decimals.
const GROUPED = "\\d{1,3}(?:[,.'’ ]\\d{2,3})*[,.'’ ]\\d{3}(?!\\d)(?:[.,]\\d{1,2}(?!\\d))?";
const PLAIN = "\\d+(?:[.,]\\d{1,2}(?!\\d))?";
const NUMBER = `(?:${GROUPED}|${PLAIN})`;
const SCALE = "(?:\\s?(?:[kKmMbB]|bn|mn)(?![\\p{L}\\p{N}]))?";
/** A number must not run into more digits, or into a decimal part that was not read. */
const NUMBER_END = "(?!\\d)(?![.,]\\d)";

const PREFIXED = new RegExp(
  `(?:(?<![\\p{L}\\p{N}])(?<code>${CODE_SOURCE})\\s?(?<codeSymbol>[$€£¥₹])?|(?<![\\p{L}])(?<symbol>${SYMBOL_SOURCE}))\\s*(?<num>${NUMBER})${NUMBER_END}(?<scale>${SCALE})(?:\\s?(?<after>${CODE_SOURCE})(?![\\p{L}\\p{N}]))?`,
  "gu",
);
const SUFFIXED = new RegExp(
  `(?<![\\p{N}$€£¥₹.,])(?<num>${NUMBER})(?<scale>${SCALE})\\s?(?:(?<symbol>${SYMBOL_SOURCE})(?!\\s?\\d)(?![\\p{L}])|(?<code>${CODE_SOURCE})(?![\\p{L}\\p{N}]))`,
  "gu",
);

function symbolCurrency(symbol: string): string {
  const exact = SYMBOLS.find(([s]) => s === symbol) ?? SYMBOLS.find(([s]) => s.toLowerCase() === symbol.toLowerCase());
  return exact?.[1] ?? "$";
}

/** "1,299.00", "1.299,00", "1 299" and "1299" are all "1299.00". */
export function decimalValue(num: string): string | null {
  let whole = num.replace(/['’ ]/g, "");
  let cents = "";
  const last = Math.max(whole.lastIndexOf("."), whole.lastIndexOf(","));
  if (last !== -1) {
    const tail = whole.slice(last + 1);
    if (tail.length <= 2) {
      cents = tail;
      whole = whole.slice(0, last);
    }
  }
  whole = whole.replace(/[.,]/g, "").replace(/^0+(?=\d)/, "");
  if (!/^\d+$/.test(whole)) return null;
  return `${whole}.${cents.padEnd(2, "0")}`;
}

/** Every price in the text, in order. The text should have plain spaces (no non-breaking ones). */
export function findMoney(text: string): Money[] {
  const found: Money[] = [];
  const add = (m: RegExpMatchArray, currency: string) => {
    const g = m.groups!;
    let num = g.num!;
    let start = m.index!;
    let end = start + m[0].length;
    // "$29 100 credits" is $29, then "100 credits": only some currencies group with spaces.
    if (num.includes(" ") && !SPACE_GROUPED.has(currency)) {
      if (start + m[0].indexOf(num) === start) {
        // Number first ("5 000 $"): keep the last group.
        const cut = num.lastIndexOf(" ") + 1;
        num = num.slice(cut);
        start += cut;
      } else {
        num = num.slice(0, num.indexOf(" "));
        end = start + m[0].indexOf(g.num!) + num.length;
      }
    }
    const value = decimalValue(num);
    if (value === null) return;
    const scale = end === m.index! + m[0].length && g.scale ? g.scale.trim().toLowerCase()[0]! : "";
    if (found.some((f) => start < f.end && end > f.start)) return;
    found.push({ currency, value: value + scale, raw: text.slice(start, end).trim(), start, end });
  };
  for (const m of text.matchAll(PREFIXED)) {
    const g = m.groups!;
    add(m, (g.after ?? g.code)?.toUpperCase() ?? symbolCurrency(g.symbol!));
  }
  for (const m of text.matchAll(SUFFIXED)) {
    const g = m.groups!;
    add(m, g.code?.toUpperCase() ?? symbolCurrency(g.symbol!));
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * Whether a price on the page is the expected one. A plain "$" in the
 * question means a plain "$" on the page, whatever dollars those are; "USD"
 * also accepts a plain "$", because that is how US prices are written.
 */
export function sameMoney(expected: Pick<Money, "currency" | "value">, found: Pick<Money, "currency" | "value" | "raw">): boolean {
  if (expected.value !== found.value) return false;
  if (expected.currency === found.currency) return true;
  if (expected.currency === "$") return found.currency === "USD" || /^\$/.test(found.raw);
  if (expected.currency === "USD") return found.currency === "$";
  return false;
}

export type BillingPeriod = "month" | "year" | "week" | "day" | "hour";

const PERIOD = /(?<![\p{L}\p{N}])(?:(mo|mos|mth|month|monthly)|(yr|year|yearly|annually|annum|annual)|(wk|week|weekly)|(day|daily)|(hr|hour|hourly))(?![\p{L}\p{N}])/iu;

/** The billing period named in a short text ("/mo", "per month", "a year"), or null. */
export function findPeriod(text: string): BillingPeriod | null {
  const m = PERIOD.exec(text);
  if (!m) return null;
  return m[1] ? "month" : m[2] ? "year" : m[3] ? "week" : m[4] ? "day" : "hour";
}

export interface ExpectedPrice extends Money {
  period: BillingPeriod | null;
}

/** The expected text when it is a price and nothing else ("$29", "29 €", "$29/month"); null for other text. */
export function parseExpectedPrice(text: string): ExpectedPrice | null {
  const clean = text.replace(/[\s\u00a0\u202f\u2009]+/g, " ").trim();
  const [money, ...others] = findMoney(clean);
  if (!money || others.length > 0) return null;
  const before = clean.slice(0, money.start).trim();
  const after = clean.slice(money.end).trim();
  if (before) return null;
  if (!after) return { ...money, period: null };
  if (!/^(?:\/|per|a|an|each|every)?\s*[\p{L}]+$/iu.test(after)) return null;
  const period = findPeriod(after);
  return period ? { ...money, period } : null;
}
