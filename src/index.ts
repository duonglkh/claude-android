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
