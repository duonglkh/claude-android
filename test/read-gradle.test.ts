import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { readGradle } from "../src/tools/read-gradle.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");

describe("readGradle — convention-plugin project", () => {
  const modulePath = join(fixtures, "convention-plugin-project", "app");

  it("falls back to build-logic for compileSdk/minSdk/targetSdk and warns about it", async () => {
    const result = await readGradle({ modulePath });

    expect(result.compileSdk).toBe("36");
    expect(result.minSdk).toBe("26");
    expect(result.targetSdk).toBe("36");
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings.join(" ")).toContain("build-logic convention plugin");
  });

  it("reads values the module's own build.gradle.kts does declare, without fallback noise", async () => {
    const result = await readGradle({ modulePath });

    expect(result.namespace).toBe("com.example.sampleapp");
    expect(result.applicationId).toBe("com.example.sample");
    expect(result.versionName).toBe("1.0.6");
  });

  it("extracts productFlavors and buildTypes names", async () => {
    const result = await readGradle({ modulePath });

    expect(result.productFlavors.sort()).toEqual(["production", "staging"]);
    expect(result.buildTypes.sort()).toEqual(["debug", "release"]);
  });

  it("detects Compose via the convention-plugin alias, not just buildFeatures.compose", async () => {
    const result = await readGradle({ modulePath });

    expect(result.composeEnabled).toBe(true);
  });

  it("extracts plugin aliases", async () => {
    const result = await readGradle({ modulePath });

    expect(result.plugins).toContain("libs.plugins.hidev.android.app");
    expect(result.plugins).toContain("libs.plugins.hidev.android.compose");
  });
});

describe("readGradle — legacy (no convention plugin) project", () => {
  const modulePath = join(fixtures, "legacy-project", "app");

  it("reads compileSdk/minSdk/targetSdk directly, with no fallback warnings", async () => {
    const result = await readGradle({ modulePath });

    expect(result.compileSdk).toBe("36");
    expect(result.minSdk).toBe("26");
    expect(result.targetSdk).toBe("36");
    expect(result.warnings).toEqual([]);
  });

  it("does not report Compose when nothing indicates it", async () => {
    const result = await readGradle({ modulePath });

    expect(result.composeEnabled).toBe(false);
  });

  it("extracts a single buildType and no productFlavors", async () => {
    const result = await readGradle({ modulePath });

    expect(result.buildTypes).toEqual(["release"]);
    expect(result.productFlavors).toEqual([]);
  });
});

describe("readGradle — error handling", () => {
  it("throws when no build.gradle(.kts) exists in the given module path", async () => {
    await expect(
      readGradle({ modulePath: join(fixtures, "does-not-exist") }),
    ).rejects.toThrow(/No build\.gradle/);
  });
});
