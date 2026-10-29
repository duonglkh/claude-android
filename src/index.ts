#!/usr/bin/env node
/**
 * claude-android — MCP server entry point.
 *
 * Exposes read-only tools to inspect an Android project structure
 * (Gradle, AndroidManifest, ProGuard rules) so Claude can reason about
 * the project without grepping files itself.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  getProjectInfo,
  getProjectInfoInputSchema,
} from "./tools/get-project-info.js";
import { readGradle, readGradleInputSchema } from "./tools/read-gradle.js";
import {
  readManifest,
  readManifestInputSchema,
} from "./tools/read-manifest.js";
import {
  readProguardRules,
  readProguardRulesInputSchema,
} from "./tools/read-proguard-rules.js";
import {
  readStringCatalog,
  readStringCatalogInputSchema,
} from "./tools/read-string-catalog.js";

const VERSION = "0.1.0";

const server = new Server(
  { name: "claude-android", version: VERSION },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "get_project_info",
      description:
        "Read root Android project info: AGP version, Kotlin version, modules list, project name. " +
        "Pass `projectPath` = absolute path to the project root (the directory containing settings.gradle.kts).",
      inputSchema: getProjectInfoInputSchema,
    },
    {
      name: "read_gradle",
      description:
        "Read a module's build.gradle.kts and return parsed structure: plugins, android { } block (including " +
        "productFlavors/buildTypes names), dependencies block. If compileSdk/minSdk/targetSdk aren't declared in " +
        "the module's own file (common with build-logic convention plugins), falls back to scanning build-logic/ " +
        "and flags it in `warnings` — treat those three fields as a heuristic, not a Gradle-evaluated value, when " +
        "`warnings` is non-empty. " +
        "Pass `modulePath` = absolute path to the module directory (e.g. /path/to/project/app).",
      inputSchema: readGradleInputSchema,
    },
    {
      name: "read_manifest",
      description:
        "Read AndroidManifest.xml and return parsed structure: package, permissions, application class, activities. " +
        "Pass `manifestPath` = absolute path to the AndroidManifest.xml file.",
      inputSchema: readManifestInputSchema,
    },
    {
      name: "read_proguard_rules",
      description:
        "Parse a ProGuard/R8 rules file into structured sections: each section pairs the rule(s) with the " +
        "comment immediately above them (if any), since that comment is often the only record of WHY a rule " +
        "exists. Does not judge which rules are redundant — that's a job for reasoning over the output, not " +
        "this tool. Never edit the file; this tool only reads it. " +
        "Pass `filePath` = absolute path to the .pro file (e.g. /path/to/project/app/proguard-rules.pro).",
      inputSchema: readProguardRulesInputSchema,
    },
    {
      name: "read_string_catalog",
      description:
        "Read a module's values/strings.xml plus every values-<locale>/strings.xml next to it, and report per-locale " +
        "missing/extra keys (string, plurals, string-array). Skips non-locale resource qualifiers (values-sw600dp, " +
        "values-v31, values-night, ...) rather than miscounting them as locales. translatable=\"false\" keys are " +
        "excluded from the missing-key check. Flags locale directories using a modern ISO code where Android's " +
        "qualifier resolution still expects the historical one (values-id should be values-in, values-he should " +
        "be values-iw, values-yi should be values-ji) in `warnings`. " +
        "Pass `modulePath` = absolute path to the module directory (e.g. /path/to/project/feature/rooms).",
      inputSchema: readStringCatalogInputSchema,
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "get_project_info": {
        const result = await getProjectInfo(
          args as { projectPath: string },
        );
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      case "read_gradle": {
        const result = await readGradle(args as { modulePath: string });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      case "read_manifest": {
        const result = await readManifest(
          args as { manifestPath: string },
        );
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      case "read_proguard_rules": {
        const result = await readProguardRules(args as { filePath: string });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      case "read_string_catalog": {
        const result = await readStringCatalog(
          args as { modulePath: string },
        );
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: "text", text: `Tool '${name}' failed: ${message}` }],
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`claude-android MCP server v${VERSION} listening on stdio`);
