import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import { readProguardRules } from "../src/tools/read-proguard-rules.js";

const here = dirname(fileURLToPath(import.meta.url));
const filePath = join(here, "fixtures", "proguard", "sample-rules.pro");

describe("readProguardRules", () => {
  it("pairs each rule with the comment immediately above it", async () => {
    const result = await readProguardRules({ filePath });

    const navigationSection = result.sections.find((s) =>
      s.rules.some((r) => r.target === "class com.example.app.navigation.**"),
    );
    expect(navigationSection).toBeDefined();
    expect(navigationSection?.comment).toContain("survives process death");
    expect(navigationSection?.comment).toContain("Serializable");
  });

  it("joins a multi-line member block into a single rule instead of splitting by line", async () => {
    const result = await readProguardRules({ filePath });

    const companionRule = result.sections
      .flatMap((s) => s.rules)
      .find((r) => r.raw.includes("Companion"));

    expect(companionRule?.directive).toBe("keepclassmembers");
    expect(companionRule?.target).toBe("class com.example.app.core.model.**");
    expect(companionRule?.members).toBe("*** Companion;");
  });

  it("splits consecutive single-line rules in the same comment block into separate rules", async () => {
    const result = await readProguardRules({ filePath });

    const socketSection = result.sections.find((s) =>
      s.comment?.includes("Socket.IO"),
    );
    expect(socketSection?.rules).toHaveLength(2);
    expect(socketSection?.rules.map((r) => r.target)).toEqual([
      "io.socket.**",
      "org.conscrypt.**",
    ]);
  });

  it("extracts modifiers from a comma-joined directive", async () => {
    const result = await readProguardRules({ filePath });

    const serializerRule = result.sections
      .flatMap((s) => s.rules)
      .find((r) => r.target?.includes("$$serializer"));

    expect(serializerRule?.directive).toBe("keep");
    expect(serializerRule?.modifiers).toEqual(["includedescriptorclasses"]);
  });

  it("captures the leading file-banner comment separately from any rule section", async () => {
    const result = await readProguardRules({ filePath });

    expect(result.fileHeaderComment).toContain("R8 rules");
    expect(result.warnings).toEqual([]);
  });

  it("counts every rule across every section", async () => {
    const result = await readProguardRules({ filePath });

    // keepattributes x2, keepclassmembers, keep(serializer), keep(navigation),
    // dontwarn x2 = 7
    expect(result.ruleCount).toBe(7);
  });

  it("throws a clear error for a missing file", async () => {
    await expect(
      readProguardRules({ filePath: join(here, "fixtures", "proguard", "nope.pro") }),
    ).rejects.toThrow(/Could not read ProGuard rules file/);
  });
});
