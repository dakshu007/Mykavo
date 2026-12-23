import { describe, expect, it } from "vitest";
import { decimalValue, findMoney, findPeriod, parseExpectedPrice, sameMoney } from "./money";

const has = (expected: string, page: string) => findMoney(page).some((m) => sameMoney(parseExpectedPrice(expected)!, m));

describe("prices", () => {
  it.each([
    ["$29", "$29"],
    ["$29", "$ 29"],
    ["$29", "$29.00"],
    ["$29.00", "$29"],
    ["$29", "Pro is $29/month"],
    ["$29", "$29 USD"],
    ["$29", "US$29"],
    ["$29", "from $29."],
    ["$29", "$29, billed monthly"],
    ["US$29", "$29"],
    ["29 USD", "USD 29"],
    ["$29", "$29 Try it free"],
    ["$1299", "$1,299"],
    ["$1,299.00", "$1299"],
    ["€1.299,00", "1 299 €"],
    ["29 €", "€29"],
    ["€29,99", "29.99 €"],
    ["£9.50", "£9.5"],
    ["₹1,29,999", "₹129999"],
    ["CHF 1'299", "CHF 1299"],
    ["$29k", "$29 K"],
    ["299 kr", "299 kr"],
  ])("%s matches %s", (expected, page) => expect(has(expected, page)).toBe(true));

  it.each([
    ["$29", "$290"],
    ["$29", "$29.99"],
    ["$29", "$29,99"],
    ["$29", "$2.9"],
    ["$29", "$129"],
    ["$29", "$1,29,000"],
    ["$29", "$29,000"],
    ["$29", "$29k"],
    ["$29", "€29"],
    ["$29", "C$29"],
    ["$29", "29 days"],
    ["$29", "$2 9"],
    ["$29.99", "$29"],
    ["$29.99", "$29.9"],
    ["$290", "$29"],
    ["$1,299", "$12.99"],
    ["$29", "$29.999"],
  ])("%s is not %s", (expected, page) => expect(has(expected, page)).toBe(false));

  it("keeps a price apart from the number after it", () => {
    expect(findMoney("$29 100 credits").map((m) => m.raw)).toEqual(["$29"]);
    expect(findMoney("$49 $29").map((m) => m.value)).toEqual(["49.00", "29.00"]);
    expect(findMoney("Save 29 $49").map((m) => m.raw)).toEqual(["$49"]);
  });

  it("finds each price once and reports it as written", () => {
    expect(findMoney("Now $29.00, was $49").map((m) => m.raw)).toEqual(["$29.00", "$49"]);
    expect(findMoney("USD $29").map((m) => [m.raw, m.currency])).toEqual([["USD $29", "USD"]]);
  });

  it("reads values as text, not floating point", () => {
    expect(decimalValue("0029")).toBe("29.00");
    expect(decimalValue("1.299")).toBe("1299.00");
    expect(decimalValue("29.5")).toBe("29.50");
  });
});

describe("what counts as a price in the question", () => {
  it("is a price alone, or with its period", () => {
    expect(parseExpectedPrice("$29")?.period).toBeNull();
    expect(parseExpectedPrice("$29/month")?.period).toBe("month");
    expect(parseExpectedPrice("$290 per year")?.period).toBe("year");
    expect(parseExpectedPrice("29\u00a0€ / mo")?.value).toBe("29.00");
  });
  it("is not a sentence with a price in it, or a bare number", () => {
    for (const t of ["Save $20 today", "29", "$29 or $49", "$29 credits", "Free"]) expect(parseExpectedPrice(t)).toBeNull();
  });
  it("reads periods as whole words", () => {
    expect(findPeriod("/mo billed yearly")).toBe("month");
    expect(findPeriod("more moments")).toBeNull();
  });
});
