import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { readStringCatalog } from "../src/tools/read-string-catalog.js";

const here = dirname(fileURLToPath(import.meta.url));
const modulePath = join(here, "fixtures", "string-catalog-project", "app");

describe("readStringCatalog", () => {
  it("excludes translatable=false keys from the base key set used for the missing-key check", async () => {
    const result = await readStringCatalog({ modulePath });

    expect(result.nonTranslatableKeys).toEqual(["app_name"]);
  });

  it("does not count non-locale resource qualifiers (sw600dp, v31) as locales", async () => {
    // Regression case: a naive `values-*` directory count on a real 4-module
    // project reported 24 "locales" for one module vs 22 for the others —
    // the extra two were values-sw600dp and values-v31, which aren't
    // languages at all.
    const result = await readStringCatalog({ modulePath });

    const locales = result.locales.map((l) => l.locale);
    expect(locales).not.toContain("sw600dp");
    expect(locales).not.toContain("v31");
  });

  it("reports missing keys across string, plurals and string-array tags", async () => {
    const result = await readStringCatalog({ modulePath });

    const vi = result.locales.find((l) => l.locale === "vi");
    expect(vi?.missingKeys).toEqual(["goodbye", "tabs"]);
  });

  it("reports extra (stale) keys present in a locale but not in the base file", async () => {
    const result = await readStringCatalog({ modulePath });

    const fr = result.locales.find((l) => l.locale === "fr");
    expect(fr?.missingKeys).toEqual([]);
    expect(fr?.extraKeys).toEqual(["old_unused_key"]);
  });

  it("warns when a locale dir uses the modern ISO code Android's qualifier resolution doesn't recognize", async () => {
    const result = await readStringCatalog({ modulePath });

    expect(
      result.warnings.some(
        (w) => w.includes("values-id") && w.includes("values-in"),
      ),
    ).toBe(true);
  });

  it("warns (without crashing) on a values-X dir whose qualifier it doesn't recognize", async () => {
    const result = await readStringCatalog({ modulePath });

    expect(
      result.warnings.some((w) => w.includes("values-xx-unknown")),
    ).toBe(true);
    expect(result.locales.map((l) => l.locale)).not.toContain("xx-unknown");
  });

  it("throws a clear error when the module has no values/strings.xml", async () => {
    await expect(
      readStringCatalog({
        modulePath: join(here, "fixtures", "string-catalog-project"),
      }),
    ).rejects.toThrow(/No values\/strings\.xml/);
  });
});
