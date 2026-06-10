import { promises as fs } from "node:fs";
import { join } from "node:path";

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
  dependencies: GradleDependency[];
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
  const compileSdk = androidBlock ? matchAssignment(androidBlock, "compileSdk") : null;

  const minSdk = defaultConfigBlock
    ? matchAssignment(defaultConfigBlock, "minSdk")
    : null;
  const targetSdk = defaultConfigBlock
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

  const composeEnabled = buildFeaturesBlock
    ? /compose\s*=\s*true/.test(buildFeaturesBlock)
    : false;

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
    dependencies,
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
