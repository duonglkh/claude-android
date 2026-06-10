import { promises as fs } from "node:fs";

export const readManifestInputSchema = {
  type: "object",
  properties: {
    manifestPath: {
      type: "string",
      description: "Absolute path to AndroidManifest.xml.",
    },
  },
  required: ["manifestPath"],
} as const;

export interface ManifestInfo {
  manifestPath: string;
  packageAttr: string | null;
  permissions: ManifestPermission[];
  applicationName: string | null;
  applicationLabel: string | null;
  applicationIcon: string | null;
  applicationTheme: string | null;
  usesCleartextTraffic: boolean | null;
  activities: ManifestActivity[];
  services: string[];
  receivers: string[];
  providers: string[];
}

export interface ManifestPermission {
  name: string;
  maxSdkVersion: number | null;
}

export interface ManifestActivity {
  name: string;
  exported: boolean | null;
  isLauncher: boolean;
}

export async function readManifest({
  manifestPath,
}: {
  manifestPath: string;
}): Promise<ManifestInfo> {
  const src = await fs.readFile(manifestPath, "utf8");

  // <manifest package="..." />  (legacy; deprecated but still present in older projects)
  const packageAttr = attr(src.match(/<manifest\b[^>]*>/)?.[0] ?? "", "package");

  const permissions: ManifestPermission[] = Array.from(
    src.matchAll(/<uses-permission\b[^/>]*\/?>/g),
    (m) => m[0],
  ).map((tag) => ({
    name: attr(tag, "android:name") ?? "",
    maxSdkVersion: attrNumber(tag, "android:maxSdkVersion"),
  }));

  // <application name="..." label="..." icon="..." theme="..." usesCleartextTraffic="...">
  const appTag = src.match(/<application\b[^>]*>/)?.[0] ?? "";
  const applicationName = attr(appTag, "android:name");
  const applicationLabel = attr(appTag, "android:label");
  const applicationIcon = attr(appTag, "android:icon");
  const applicationTheme = attr(appTag, "android:theme");
  const usesCleartextTrafficRaw = attr(appTag, "android:usesCleartextTraffic");
  const usesCleartextTraffic = usesCleartextTrafficRaw == null
    ? null
    : usesCleartextTrafficRaw === "true";

  // Activities
  const activityBlocks = Array.from(
    src.matchAll(/<activity\b[^>]*>([\s\S]*?)<\/activity>|<activity\b[^/>]*\/>/g),
    (m) => m[0],
  );
  const activities: ManifestActivity[] = activityBlocks.map((block) => {
    const openTag = block.match(/<activity\b[^>]*>/)?.[0] ?? block;
    const name = attr(openTag, "android:name") ?? "";
    const exportedRaw = attr(openTag, "android:exported");
    const exported = exportedRaw == null ? null : exportedRaw === "true";
    const isLauncher = /android\.intent\.category\.LAUNCHER/.test(block);
    return { name, exported, isLauncher };
  });

  const services = Array.from(
    src.matchAll(/<service\b[^>]*android:name=["']([^"']+)["']/g),
    (m) => m[1],
  );
  const receivers = Array.from(
    src.matchAll(/<receiver\b[^>]*android:name=["']([^"']+)["']/g),
    (m) => m[1],
  );
  const providers = Array.from(
    src.matchAll(/<provider\b[^>]*android:name=["']([^"']+)["']/g),
    (m) => m[1],
  );

  return {
    manifestPath,
    packageAttr,
    permissions,
    applicationName,
    applicationLabel,
    applicationIcon,
    applicationTheme,
    usesCleartextTraffic,
    activities,
    services,
    receivers,
    providers,
  };
}

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name.replace(":", "\\:")}\\s*=\\s*["']([^"']*)["']`);
  const m = tag.match(re);
  return m ? m[1] : null;
}

function attrNumber(tag: string, name: string): number | null {
  const raw = attr(tag, name);
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
