import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { LOGO_GOLD, PAGE_PATH, SPARK_PATH } from "@/lib/logo-paths";

const parts = (d: string) => d.split(/(?=M)/).filter(Boolean).sort();

describe("the logo", () => {
  it("is the website's original mark, in the same gold", () => {
    const web = readFileSync(resolve(__dirname, "../../../web/src/components/brand/logo-paths.ts"), "utf8");
    const mark = /MARK_PATH\s*=\s*"([^"]+)"/.exec(web)?.[1] ?? "";
    expect(parts(PAGE_PATH + SPARK_PATH)).toEqual(parts(mark));
    expect(web).toContain(`BRAND_GOLD = "${LOGO_GOLD}"`);
  });
});
