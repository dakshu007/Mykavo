import { describe, expect, it } from "vitest";
import {
  activeCampaign,
  campaignCovers,
  campaignEndsLabel,
  campaignPlansLabel,
  campaignPrice,
  campaignWindows,
  campaignsForYear,
  countdownParts,
  formatUsd,
  nextCampaign,
  welcomedYear,
} from "./campaign";

const ist = (iso: string) => new Date(`${iso}+05:30`);

describe("Halloween every year", () => {
  it("runs a month before Halloween until two days after it", () => {
    const h = campaignsForYear(2027).find((c) => c.id === "halloween-2027")!;
    expect(h.startsAt).toEqual(ist("2027-10-01T00:00:00"));
    expect(h.endsAt).toEqual(ist("2027-11-03T00:00:00"));
    expect(h).toMatchObject({ code: "SPOOKY30", percent: 30, cycles: 3, plans: ["pro", "agency"], page: "/pricing" });
  });

  it("ended early in 2026 to make way for Black Friday", () => {
    const h = campaignsForYear(2026).find((c) => c.id === "halloween-2026")!;
    expect(h.startsAt).toEqual(ist("2026-10-20T00:00:00"));
    expect(h.endsAt).toEqual(ist("2026-10-31T00:00:00"));
  });

  it("is on inside the window and off outside it, every year", () => {
    expect(activeCampaign(ist("2026-10-19T23:59:59"))).toBeNull();
    expect(activeCampaign(ist("2026-10-20T00:00:00"))?.id).toBe("halloween-2026");
    expect(activeCampaign(ist("2026-10-30T23:59:59"))?.id).toBe("halloween-2026");
    expect(activeCampaign(ist("2026-10-31T00:00:00"))?.id).toBe("black-friday-2026");

    expect(activeCampaign(ist("2027-09-30T23:59:59"))).toBeNull();
    expect(activeCampaign(ist("2027-10-15T12:00:00"))?.id).toBe("halloween-2027");
    expect(activeCampaign(ist("2027-11-02T23:59:59"))?.id).toBe("halloween-2027");
    expect(activeCampaign(ist("2027-11-03T00:00:00"))).toBeNull();
    expect(activeCampaign(ist("2031-10-05T00:00:00"))?.id).toBe("halloween-2031");
  });

  it("gives the boot script the same windows", () => {
    const windows = campaignWindows(2026, 3);
    const t = ist("2028-10-10T00:00:00").getTime();
    expect(windows.some(([s, e]) => t >= s && t < e)).toBe(true);
    const off = ist("2028-09-20T00:00:00").getTime();
    expect(windows.some(([s, e]) => off >= s && off < e)).toBe(false);
  });
});

describe("Black Friday every year", () => {
  it("discounts Pro only, from 20 November until the code expires on 15 December", () => {
    const bf = campaignsForYear(2027).find((c) => c.id === "black-friday-2027")!;
    expect(bf).toMatchObject({ code: "BLACKFRIDAY50", percent: 50, cycles: 3, plans: ["pro"], page: "/black-friday" });
    expect(bf.startsAt).toEqual(ist("2027-11-20T00:00:00"));
    expect(bf.endsAt).toEqual(ist("2027-12-16T00:00:00"));
  });

  it("started straight after Halloween in 2026 and ended a day early for Christmas", () => {
    const bf = campaignsForYear(2026).find((c) => c.id === "black-friday-2026")!;
    expect(bf.startsAt).toEqual(ist("2026-10-31T00:00:00"));
    expect(bf.endsAt).toEqual(ist("2026-12-15T00:00:00"));
    expect(activeCampaign(ist("2026-10-31T00:00:00"))?.id).toBe("black-friday-2026");
  });

  it("is on inside the window and off outside it", () => {
    expect(activeCampaign(ist("2027-11-19T23:59:59"))).toBeNull();
    expect(activeCampaign(ist("2026-11-27T10:00:00"))?.id).toBe("black-friday-2026");
    expect(activeCampaign(ist("2026-12-14T23:59:59"))?.id).toBe("black-friday-2026");
    expect(activeCampaign(ist("2026-12-15T00:00:00"))?.id).not.toBe("black-friday-2026");
    expect(activeCampaign(ist("2027-12-15T23:59:59"))?.id).toBe("black-friday-2027");
  });

  it("names the next run before it starts, and none once it is over", () => {
    expect(nextCampaign("black-friday", ist("2027-11-01T00:00:00"))?.id).toBe("black-friday-2027");
    expect(nextCampaign("black-friday", ist("2026-12-20T00:00:00"))?.id).toBe("black-friday-2027");
  });

  it("covers only the plans its code is for", () => {
    const bf = campaignsForYear(2026).find((c) => c.id === "black-friday-2026")!;
    expect(campaignCovers(bf, "pro")).toBe(true);
    expect(campaignCovers(bf, "agency")).toBe(false);
    expect(campaignPlansLabel(bf)).toBe("Pro");
    expect(campaignPlansLabel(campaignsForYear(2026)[0]!)).toBe("Pro and Agency");
  });
});

describe("Christmas every year", () => {
  it("discounts both paid plans from 16 to 26 December", () => {
    const x = campaignsForYear(2027).find((c) => c.id === "christmas-2027")!;
    expect(x).toMatchObject({
      code: "XMAS30",
      percent: 30,
      cycles: 3,
      plans: ["pro", "agency"],
      theme: "christmas",
      page: "/pricing",
    });
    expect(x.startsAt).toEqual(ist("2027-12-16T00:00:00"));
    expect(x.endsAt).toEqual(ist("2027-12-27T00:00:00"));
    expect(x.renews).toBe(true);
  });

  it("started a day early in 2026, straight after Black Friday", () => {
    const x = campaignsForYear(2026).find((c) => c.id === "christmas-2026")!;
    expect(x.startsAt).toEqual(ist("2026-12-15T00:00:00"));
    expect(x.endsAt).toEqual(ist("2026-12-27T00:00:00"));
  });

  it("takes over the moment Black Friday ends, every year", () => {
    expect(activeCampaign(ist("2026-12-14T23:59:59"))?.id).toBe("black-friday-2026");
    expect(activeCampaign(ist("2026-12-15T00:00:00"))?.id).toBe("christmas-2026");
    expect(activeCampaign(ist("2026-12-25T12:00:00"))?.id).toBe("christmas-2026");
    expect(activeCampaign(ist("2026-12-26T23:59:59"))?.id).toBe("christmas-2026");
    expect(activeCampaign(ist("2027-12-15T23:59:59"))?.id).toBe("black-friday-2027");
    for (const y of [2027, 2028, 2031]) {
      expect(activeCampaign(ist(`${y}-12-16T00:00:00`))?.id).toBe(`christmas-${y}`);
      expect(activeCampaign(ist(`${y}-12-26T23:59:59`))?.id).toBe(`christmas-${y}`);
    }
  });

  it("covers Pro and Agency, not the retired Starter", () => {
    const x = campaignsForYear(2026).find((c) => c.id === "christmas-2026")!;
    expect(campaignCovers(x, "starter")).toBe(false);
    expect(campaignCovers(x, "pro")).toBe(true);
    expect(campaignCovers(x, "agency")).toBe(true);
    expect(campaignPlansLabel(x)).toBe("Pro and Agency");
    expect(campaignPrice(7, 30)).toBe(4.9);
    expect(formatUsd(4.9)).toBe("$4.90");
  });
});

describe("New Year every year", () => {
  it("takes 40% off every paid plan from 27 December through 5 January", () => {
    const n = campaignsForYear(2026).find((c) => c.id === "new-year-2026")!;
    expect(n).toMatchObject({ code: "NEWYEAR40", percent: 40, cycles: 3, plans: ["pro", "agency"], theme: "new-year" });
    expect(n.startsAt).toEqual(ist("2026-12-27T00:00:00"));
    expect(n.endsAt).toEqual(ist("2027-01-06T00:00:00"));
  });

  it("follows Christmas without a gap and ends after 5 January", () => {
    for (const y of [2026, 2027, 2030]) {
      expect(activeCampaign(ist(`${y}-12-26T23:59:59`))?.id).toBe(`christmas-${y}`);
      expect(activeCampaign(ist(`${y}-12-27T00:00:00`))?.id).toBe(`new-year-${y}`);
      expect(activeCampaign(ist(`${y + 1}-01-05T23:59:59`))?.id).toBe(`new-year-${y}`);
      expect(activeCampaign(ist(`${y + 1}-01-06T00:00:00`))).toBeNull();
    }
  });

  it("names the year it welcomes, before and after midnight", () => {
    expect(welcomedYear(campaignsForYear(2026).find((c) => c.theme === "new-year")!)).toBe(2027);
  });

  it("only Christmas turns its own code back on", () => {
    expect(campaignsForYear(2027).filter((c) => c.renews).map((c) => c.theme)).toEqual(["christmas"]);
  });

  it("never overlaps another offer", () => {
    const all = [2026, 2027, 2028].flatMap(campaignsForYear).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    for (let i = 1; i < all.length; i++) expect(all[i]!.startsAt.getTime()).toBeGreaterThanOrEqual(all[i - 1]!.endsAt.getTime());
  });

  it("gives the boot script a window that covers New Year's Day", () => {
    const t = ist("2027-01-01T10:00:00").getTime();
    expect(campaignWindows(2027, 1).some(([s, e]) => t >= s && t < e)).toBe(true);
  });
});

describe("prices", () => {
  it("takes the percent off to the cent", () => {
    expect(campaignPrice(20, 30)).toBe(14);
    expect(campaignPrice(79, 30)).toBe(55.3);
    expect(formatUsd(14)).toBe("$14");
    expect(formatUsd(55.3)).toBe("$55.30");
  });
});

describe("countdown", () => {
  const end = ist("2026-11-06T00:00:00");
  it("splits the time left and stops at zero", () => {
    const now = new Date(end.getTime() - (2 * 86_400 + 3 * 3_600 + 4 * 60 + 5) * 1000);
    expect(countdownParts(end, now)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5, done: false });
    expect(countdownParts(end, end).done).toBe(true);
  });

  it("labels the last days", () => {
    const h = campaignsForYear(2026)[0]!;
    const e = h.endsAt.getTime();
    expect(campaignEndsLabel(h, new Date(e - 5 * 86_400_000 + 1))).toBe("Ends in 5 days");
    expect(campaignEndsLabel(h, new Date(e - 30 * 3_600_000))).toBe("Ends tomorrow");
    expect(campaignEndsLabel(h, new Date(e - 3_600_000))).toBe("Ends today");
  });
});
