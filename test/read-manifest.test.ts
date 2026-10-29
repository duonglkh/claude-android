import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { readManifest } from "../src/tools/read-manifest.js";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(
  here,
  "fixtures",
  "convention-plugin-project",
  "app",
  "src",
  "main",
  "AndroidManifest.xml",
);

describe("readManifest", () => {
  it("finds a self-closing <activity .../> even when an attribute value contains a slash", async () => {
    // Regression test: a previous regex (`[^/>]*`) treated the `/` inside
    // android:theme="@style/Theme.SampleApp" as the end of the tag, so
    // self-closing activities with a themed/styled attribute were silently
    // dropped from the result.
    const result = await readManifest({ manifestPath });

    const names = result.activities.map((a) => a.name);
    expect(names).toContain(".CanvasActivity");
    expect(names).toContain(".MainActivity");
    expect(result.activities).toHaveLength(2);
  });

  it("reads exported + launcher flags correctly for both tag shapes", async () => {
    const result = await readManifest({ manifestPath });

    const main = result.activities.find((a) => a.name === ".MainActivity");
    const canvas = result.activities.find((a) => a.name === ".CanvasActivity");

    expect(main?.exported).toBe(true);
    expect(main?.isLauncher).toBe(true);
    expect(canvas?.exported).toBe(false);
    expect(canvas?.isLauncher).toBe(false);
  });

  it("reads permissions including maxSdkVersion", async () => {
    const result = await readManifest({ manifestPath });

    expect(result.permissions).toEqual([
      { name: "android.permission.INTERNET", maxSdkVersion: null },
      {
        name: "android.permission.WRITE_EXTERNAL_STORAGE",
        maxSdkVersion: 28,
      },
    ]);
  });

  it("reads the provider declared in the manifest", async () => {
    const result = await readManifest({ manifestPath });

    expect(result.providers).toEqual(["androidx.core.content.FileProvider"]);
  });

  it("returns null packageAttr for a manifest with no legacy package= (modern namespace-based project)", async () => {
    const result = await readManifest({ manifestPath });

    expect(result.packageAttr).toBeNull();
  });
});
