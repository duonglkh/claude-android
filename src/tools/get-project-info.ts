import { promises as fs } from "node:fs";
import { join } from "node:path";

export const getProjectInfoInputSchema = {
  type: "object",
  properties: {
    projectPath: {
      type: "string",
      description: "Absolute path to the Android project root.",
    },
  },
  required: ["projectPath"],
} as const;

export interface ProjectInfo {
  projectPath: string;
  rootProjectName: string | null;
  modules: string[];
  agpVersion: string | null;
  kotlinVersion: string | null;
  composeBomVersion: string | null;
  isKmp: boolean;
  hasBuildLogic: boolean;
  warnings: string[];
}

/** Read top-level Android project info. */
export async function getProjectInfo({
  projectPath,
}: {
  projectPath: string;
}): Promise<ProjectInfo> {
  const warnings: string[] = [];

  const settingsPath = await firstExisting(projectPath, [
    "settings.gradle.kts",
    "settings.gradle",
  ]);
  if (!settingsPath) {
    throw new Error(
      `No settings.gradle(.kts) found at ${projectPath}. Is this an Android project root?`,
    );
  }
  const settings = await fs.readFile(settingsPath, "utf8");

  const rootProjectName = matchOne(
    settings,
    /rootProject\.name\s*=\s*["']([^"']+)["']/,
  );

  // include(":app"), include(":shared")
  const modules = Array.from(
    settings.matchAll(/include\s*\(?\s*["']:([^"']+)["']\s*\)?/g),
    (m) => m[1],
  );

  // Look for libs.versions.toml first (modern catalog)
  const catalogPath = join(projectPath, "gradle", "libs.versions.toml");
  let agpVersion: string | null = null;
  let kotlinVersion: string | null = null;
  let composeBomVersion: string | null = null;
  if (await exists(catalogPath)) {
    const catalog = await fs.readFile(catalogPath, "utf8");
    agpVersion = matchOne(catalog, /^agp\s*=\s*["']([^"']+)["']/m);
    kotlinVersion = matchOne(catalog, /^kotlin\s*=\s*["']([^"']+)["']/m);
    composeBomVersion = matchOne(
      catalog,
      /^compose[-_]bom\s*=\s*["']([^"']+)["']/m,
    );
  } else {
    warnings.push(
      "gradle/libs.versions.toml not found — falling back to scanning root build.gradle(.kts).",
    );
    const rootBuildPath = await firstExisting(projectPath, [
      "build.gradle.kts",
      "build.gradle",
    ]);
    if (rootBuildPath) {
      const rootBuild = await fs.readFile(rootBuildPath, "utf8");
      agpVersion = matchOne(
        rootBuild,
        /com\.android\.tools\.build:gradle:([^"']+)/,
      );
      kotlinVersion = matchOne(
        rootBuild,
        /kotlinVersion\s*=\s*["']([^"']+)["']/,
      );
    }
  }

  const hasBuildLogic = await exists(join(projectPath, "build-logic"));
  // KMP heuristic: shared module with src/commonMain, or kotlin-multiplatform plugin.
  const isKmp =
    (await exists(join(projectPath, "shared", "src", "commonMain"))) ||
    settings.includes("kotlinMultiplatform") ||
    settings.includes("multiplatform");

  return {
    projectPath,
    rootProjectName,
    modules,
    agpVersion,
    kotlinVersion,
    composeBomVersion,
    isKmp,
    hasBuildLogic,
    warnings,
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

async function firstExisting(
  base: string,
  candidates: string[],
): Promise<string | null> {
  for (const c of candidates) {
    const p = join(base, c);
    if (await exists(p)) return p;
  }
  return null;
}

function matchOne(text: string, re: RegExp): string | null {
  const m = text.match(re);
  return m ? m[1].trim() : null;
}
