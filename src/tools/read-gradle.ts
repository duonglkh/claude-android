import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

export const readGradleInputSchema = {
  type: "object",
  properties: {
    modulePath: {
      type: "string",
      description: "Absolute path to the Gradle module directory.",
    },
  },
  required: ["modulePath"],
} as const;

export interface GradleModule {
  modulePath: string;
  buildFile: string;
  plugins: string[];
  namespace: string | null;
  compileSdk: string | null;
  minSdk: string | null;
  targetSdk: string | null;
  applicationId: string | null;
  versionCode: string | null;
  versionName: string | null;
  composeEnabled: boolean;
  productFlavors: string[];
  buildTypes: string[];
  dependencies: GradleDependency[];
  warnings: string[];
  raw: { length: number };
}

export interface GradleDependency {
  configuration: string; // implementation, api, ksp, testImplementation, ...
  notation: string; // "androidx.core:core-ktx:1.13.1" or "libs.androidx.core.ktx"
}

export async function readGradle({
  modulePath,
}: {
  modulePath: string;
}): Promise<GradleModule> {
  const buildFile =
    (await firstExisting(modulePath, ["build.gradle.kts", "build.gradle"])) ??
    null;

  if (!buildFile) {
    throw new Error(`No build.gradle(.kts) in ${modulePath}`);
  }
  const src = await fs.readFile(buildFile, "utf8");

  // Plugins
  const plugins = extractPlugins(src);

  // Android block — heuristic regex extracts properties inside `android { ... }`
  const androidBlock = extractBlock(src, "android");
  const defaultConfigBlock = androidBlock
    ? extractBlock(androidBlock, "defaultConfig")
    : null;
  const buildFeaturesBlock = androidBlock
    ? extractBlock(androidBlock, "buildFeatures")
    : null;

  const namespace = androidBlock ? matchAssignment(androidBlock, "namespace") : null;
  let compileSdk = androidBlock ? matchAssignment(androidBlock, "compileSdk") : null;

  let minSdk = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "minSdk")
    : null;
  let targetSdk = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "targetSdk")
    : null;
  const applicationId = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "applicationId")
    : null;
  const versionCode = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "versionCode")
    : null;
  const versionName = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "versionName")
    : null;

  // Projects with a `build-logic` convention-plugin setup (common in multi-module
  // Kotlin DSL projects) often don't declare compileSdk/minSdk/targetSdk in the
  // module's own build.gradle.kts — they live in the convention plugin instead.
  // Fall back to scanning build-logic/**/*.kt for them, and say so in `warnings`
  // since this is a heuristic (a module could apply a *different* convention
  // plugin than the one we happened to find values in).
  const warnings: string[] = [];
  if (compileSdk === null || minSdk === null || targetSdk === null) {
    const fallback = await resolveSdkFromBuildLogic(modulePath);
    if (fallback) {
      if (compileSdk === null && fallback.compileSdk !== null) {
        compileSdk = fallback.compileSdk;
        warnings.push(
          `compileSdk not found in ${buildFile} — resolved from build-logic convention plugin (heuristic, not Gradle-evaluated).`,
        );
      }
      if (minSdk === null && fallback.minSdk !== null) {
        minSdk = fallback.minSdk;
        warnings.push(
          `minSdk not found in ${buildFile} — resolved from build-logic convention plugin (heuristic, not Gradle-evaluated).`,
        );
      }
      if (targetSdk === null && fallback.targetSdk !== null) {
        targetSdk = fallback.targetSdk;
        warnings.push(
          `targetSdk not found in ${buildFile} — resolved from build-logic convention plugin (heuristic, not Gradle-evaluated).`,
        );
      }
    }
  }

  const composeEnabled =
    (buildFeaturesBlock ? /compose\s*=\s*true/.test(buildFeaturesBlock) : false) ||
    plugins.some((p) => /compose/i.test(p));

  const buildTypesBlock = androidBlock
    ? extractBlock(androidBlock, "buildTypes")
    : null;
  const productFlavorsBlock = androidBlock
    ? extractBlock(androidBlock, "productFlavors")
    : null;
  const buildTypes = buildTypesBlock ? extractNamedBlocks(buildTypesBlock) : [];
  const productFlavors = productFlavorsBlock
    ? extractNamedBlocks(productFlavorsBlock)
    : [];

  // Dependencies
  const dependencies = extractDependencies(src);

  return {
    modulePath,
    buildFile,
    plugins,
    namespace,
    compileSdk,
    minSdk,
    targetSdk,
    applicationId,
    versionCode,
    versionName,
    composeEnabled,
    productFlavors,
    buildTypes,
    dependencies,
    warnings,
    raw: { length: src.length },
  };
}

/** Extract plugin ids declared in plugins { } block. */
function extractPlugins(src: string): string[] {
  const block = extractBlock(src, "plugins");
  if (!block) return [];

  const out = new Set<string>();
  // alias(libs.plugins.foo.bar)
  for (const m of block.matchAll(/alias\s*\(\s*libs\.plugins\.([\w.]+)\s*\)/g)) {
    out.add(`libs.plugins.${m[1]}`);
  }
  // id("com.foo.bar") or id "com.foo.bar"
  for (const m of block.matchAll(/id\s*\(?\s*["']([^"']+)["']\s*\)?/g)) {
    out.add(m[1]);
  }
  return [...out];
}

function extractDependencies(src: string): GradleDependency[] {
  const block = extractBlock(src, "dependencies");
  if (!block) return [];

  const configs = [
    "implementation",
    "api",
    "compileOnly",
    "runtimeOnly",
    "ksp",
    "kapt",
    "annotationProcessor",
    "testImplementation",
    "androidTestImplementation",
    "debugImplementation",
    "releaseImplementation",
  ];
  const out: GradleDependency[] = [];
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
    for (const cfg of configs) {
      const re = new RegExp(`^${cfg}\\s*\\(?\\s*(.+?)\\)?\\s*$`);
      const m = trimmed.match(re);
      if (m) {
        out.push({ configuration: cfg, notation: m[1].trim() });
        break;
      }
    }
  }
  return out;
}

/**
 * Extract the names of top-level entries in a `buildTypes { }` / `productFlavors { }`
 * block, e.g. `create("staging") { ... }` → "staging", `release { ... }` → "release".
 */
function extractNamedBlocks(block: string): string[] {
  const names = new Set<string>();
  for (const m of block.matchAll(/\b(?:create|getByName)\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    names.add(m[1]);
  }
  for (const m of block.matchAll(/^\s*([a-zA-Z_][\w]*)\s*\{/gm)) {
    if (m[1] !== "create" && m[1] !== "getByName") names.add(m[1]);
  }
  return [...names];
}

/**
 * Convention-plugin fallback: scan `build-logic/**\/*.kt` for `compileSdk = N`,
 * `minSdk = N`, `targetSdk = N`. Returns null if no project root / build-logic
 * directory could be found. This is a heuristic — it does not know which
 * convention plugin the module actually applies.
 */
async function resolveSdkFromBuildLogic(modulePath: string): Promise<{
  compileSdk: string | null;
  minSdk: string | null;
  targetSdk: string | null;
} | null> {
  const projectRoot = await findProjectRoot(modulePath);
  if (!projectRoot) return null;

  const buildLogicDir = join(projectRoot, "build-logic");
  if (!(await exists(buildLogicDir))) return null;

  const ktFiles = await findFilesRecursive(buildLogicDir, (name) =>
    name.endsWith(".kt"),
  );
  if (ktFiles.length === 0) return null;

  let combined = "";
  for (const f of ktFiles) {
    combined += "\n" + (await fs.readFile(f, "utf8"));
  }

  return {
    compileSdk: matchOne(combined, /\bcompileSdk\s*=\s*(\d+)/),
    minSdk: matchOne(combined, /\bminSdk\s*=\s*(\d+)/),
    targetSdk: matchOne(combined, /\btargetSdk\s*=\s*(\d+)/),
  };
}

/** Walk upward from `startDir` looking for settings.gradle(.kts). */
async function findProjectRoot(startDir: string): Promise<string | null> {
  let dir = startDir;
  for (let i = 0; i < 8; i++) {
    if (
      (await exists(join(dir, "settings.gradle.kts"))) ||
      (await exists(join(dir, "settings.gradle")))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

const SKIP_DIRS = new Set(["build", ".gradle", ".git", "node_modules"]);

/** Recursively collect files matching `matches`, skipping build/vcs output dirs. */
async function findFilesRecursive(
  dir: string,
  matches: (name: string) => boolean,
): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...(await findFilesRecursive(join(dir, entry.name), matches)));
    } else if (entry.isFile() && matches(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function matchOne(text: string, re: RegExp): string | null {
  const m = text.match(re);
  return m ? m[1].trim() : null;
}

/** Extract content of `name { ... }` block. Handles nested braces. */
function extractBlock(src: string, name: string): string | null {
  const startRe = new RegExp(`\\b${name}\\s*\\{`, "g");
  const m = startRe.exec(src);
  if (!m) return null;
  let depth = 1;
  let i = m.index + m[0].length;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    i++;
  }
  if (depth !== 0) return null;
  return src.slice(m.index + m[0].length, i - 1);
}

function matchAssignment(block: string, key: string): string | null {
  // `key = "value"` or `key = 21` or `key.set("value")`
  const re = new RegExp(`\\b${key}\\s*=\\s*([^\\n\\r;]+)`);
  const m = block.match(re);
  if (!m) return null;
  // strip surrounding quotes
  return m[1]
    .trim()
    .replace(/^["']/, "")
    .replace(/["']$/, "")
    .trim();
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
