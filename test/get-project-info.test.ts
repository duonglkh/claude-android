import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { getProjectInfo } from "../src/tools/get-project-info.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");

describe("getProjectInfo — convention-plugin project", () => {
  it("reads rootProjectName, modules and catalog versions", async () => {
    const result = await getProjectInfo({
      projectPath: join(fixtures, "convention-plugin-project"),
    });

    expect(result.rootProjectName).toBe("SampleApp");
    expect(result.modules).toEqual(["app", "core:common", "feature:canvas"]);
    expect(result.agpVersion).toBe("8.13.2");
    expect(result.kotlinVersion).toBe("2.2.0");
    expect(result.composeBomVersion).toBe("2024.12.01");
    expect(result.hasBuildLogic).toBe(true);
    expect(result.isKmp).toBe(false);
    expect(result.warnings).toEqual([]);
  });
});

describe("getProjectInfo — legacy project (no libs.versions.toml)", () => {
  it("warns and reports null versions instead of guessing", async () => {
    const result = await getProjectInfo({
      projectPath: join(fixtures, "legacy-project"),
    });

    expect(result.rootProjectName).toBe("LegacyApp");
    expect(result.modules).toEqual(["app"]);
    expect(result.hasBuildLogic).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});

describe("getProjectInfo — error handling", () => {
  it("throws a clear error when there's no settings.gradle(.kts)", async () => {
    await expect(
      getProjectInfo({ projectPath: join(fixtures, "does-not-exist") }),
    ).rejects.toThrow(/No settings\.gradle/);
  });
});
