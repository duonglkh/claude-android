import { promises as fs } from "node:fs";
import { join } from "node:path";

export const readStringCatalogInputSchema = {
  type: "object",
  properties: {
    modulePath: {
      type: "string",
      description:
        "Absolute path to the module directory containing src/main/res (e.g. /path/to/project/app).",
    },
  },
  required: ["modulePath"],
} as const;

export interface StringCatalogLocale {
  /** Resource qualifier as the directory names it, e.g. "vi", "pt-rBR". */
  locale: string;
  keyCount: number;
  missingKeys: string[];
  extraKeys: string[];
}

export interface StringCatalog {
  modulePath: string;
  baseFile: string;
  baseKeyCount: number;
  /** Keys present in the base file but marked translatable="false" — not expected in any locale. */
  nonTranslatableKeys: string[];
  locales: StringCatalogLocale[];
  warnings: string[];
}

// Historical ISO 639 remaps Android's resource qualifier resolution still uses:
// the *new* code on the left is a common mistake — aapt/aapt2 only resolve the
// *old* folder name on the right for that language.
const HISTORICAL_LOCALE_REMAPS: Record<string, string> = {
  id: "in", // Indonesian
  he: "iw", // Hebrew
  yi: "ji", // Yiddish
};

// Resource qualifiers that look like `values-X` but are NOT a locale: screen
// size/density/orientation/API-level/night-mode buckets, layout direction, etc.
const NON_LOCALE_QUALIFIER = new RegExp(
  "^(" +
    [
      "ldpi",
      "mdpi",
      "hdpi",
      "xhdpi",
      "xxhdpi",
      "xxxhdpi",
      "nodpi",
      "tvdpi",
      "anydpi",
      "night",
      "notnight",
      "land",
      "port",
      "long",
      "notlong",
      "round",
      "notround",
      "ldrtl",
      "ldltr",
      "car",
      "desk",
      "appliance",
      "watch",
      "vrheadset",
      "television",
    ].join("|") +
    "|sw\\d+dp|w\\d+dp|h\\d+dp|v\\d+)$",
);

// A plausible BCP-47-ish locale qualifier: `vi`, `pt-rBR`, `b+es+419`.
const LOCALE_QUALIFIER = /^([a-z]{2,3})(-r[A-Z]{2})?$|^b\+[a-zA-Z0-9+]+$/;

export async function readStringCatalog({
  modulePath,
}: {
  modulePath: string;
}): Promise<StringCatalog> {
  const resDir = join(modulePath, "src", "main", "res");
  const baseFile = join(resDir, "values", "strings.xml");

  let baseSrc: string;
  try {
    baseSrc = await fs.readFile(baseFile, "utf8");
  } catch {
    throw new Error(`No values/strings.xml found under ${resDir}`);
  }

  const warnings: string[] = [];
  const { keys: baseKeys, nonTranslatable: nonTranslatableKeys } =
    extractResourceKeys(baseSrc);
  const requiredKeys = new Set([...baseKeys].filter((k) => !nonTranslatableKeys.has(k)));

  let entries: string[];
  try {
    entries = await fs.readdir(resDir);
  } catch {
    throw new Error(`Could not list ${resDir}`);
  }

  const locales: StringCatalogLocale[] = [];
  for (const entry of entries) {
    const m = entry.match(/^values-(.+)$/);
    if (!m) continue;
    const qualifier = m[1];

    if (NON_LOCALE_QUALIFIER.test(qualifier)) {
      continue; // e.g. values-sw600dp, values-v31 — not a locale, skip silently.
    }
    if (!LOCALE_QUALIFIER.test(qualifier)) {
      warnings.push(
        `${entry} does not look like a known locale or config qualifier — skipped. If it IS a locale, this tool doesn't recognize its qualifier syntax yet.`,
      );
      continue;
    }
    if (qualifier in HISTORICAL_LOCALE_REMAPS) {
      warnings.push(
        `values-${qualifier} uses the modern ISO code, but Android's resource qualifier resolution for this language only recognizes the historical folder name "values-${HISTORICAL_LOCALE_REMAPS[qualifier]}". Rename the directory or this locale will never be served.`,
      );
    }

    const localeFile = join(resDir, entry, "strings.xml");
    let localeSrc: string;
    try {
      localeSrc = await fs.readFile(localeFile, "utf8");
    } catch {
      continue; // values-X dir exists but has no strings.xml (e.g. only has colors.xml) — not this tool's concern.
    }

    const { keys: localeKeys } = extractResourceKeys(localeSrc);
    const missingKeys = [...requiredKeys].filter((k) => !localeKeys.has(k)).sort();
    const extraKeys = [...localeKeys].filter((k) => !baseKeys.has(k)).sort();

    locales.push({
      locale: qualifier,
      keyCount: localeKeys.size,
      missingKeys,
      extraKeys,
    });
  }

  locales.sort((a, b) => a.locale.localeCompare(b.locale));

  return {
    modulePath,
    baseFile,
    baseKeyCount: baseKeys.size,
    nonTranslatableKeys: [...nonTranslatableKeys].sort(),
    locales,
    warnings,
  };
}

/**
 * Extract resource entry names from a strings.xml-shaped file: `<string>`,
 * `<plurals>` and `<string-array>` all declare a `name` attribute that must
 * stay aligned across locales.
 */
function extractResourceKeys(src: string): {
  keys: Set<string>;
  nonTranslatable: Set<string>;
} {
  const keys = new Set<string>();
  const nonTranslatable = new Set<string>();

  for (const m of src.matchAll(/<(string|plurals|string-array)\b([^>]*)>/g)) {
    const attrs = m[2];
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    keys.add(name);
    if (/\btranslatable\s*=\s*["']false["']/.test(attrs)) {
      nonTranslatable.add(name);
    }
  }

  return { keys, nonTranslatable };
}
