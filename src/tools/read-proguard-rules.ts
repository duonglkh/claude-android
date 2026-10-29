import { promises as fs } from "node:fs";

export const readProguardRulesInputSchema = {
  type: "object",
  properties: {
    filePath: {
      type: "string",
      description: "Absolute path to a ProGuard/R8 rules file (e.g. proguard-rules.pro).",
    },
  },
  required: ["filePath"],
} as const;

export interface ProguardRule {
  /** Full rule text exactly as written, across all its lines. */
  raw: string;
  /** Directive without leading `-` or modifiers, e.g. "keep", "dontwarn". */
  directive: string;
  /** Modifiers after the directive, e.g. ["allowobfuscation", "allowshrinking"]. */
  modifiers: string[];
  /** The class/package spec between the directive and the member block, if any. */
  target: string | null;
  /** Raw content of the outermost `{ ... }` member block, if any. */
  members: string | null;
  /** 1-based line number where this rule starts in the file. */
  lineStart: number;
}

export interface ProguardSection {
  /** Comment lines immediately preceding this group of rules, '#' stripped, joined with '\n'. Null if none. */
  comment: string | null;
  rules: ProguardRule[];
}

export interface ProguardFile {
  filePath: string;
  /** A leading comment block with no rules attached (e.g. a file banner). Null if none. */
  fileHeaderComment: string | null;
  sections: ProguardSection[];
  ruleCount: number;
  warnings: string[];
}

export async function readProguardRules({
  filePath,
}: {
  filePath: string;
}): Promise<ProguardFile> {
  let src: string;
  try {
    src = await fs.readFile(filePath, "utf8");
  } catch {
    throw new Error(`Could not read ProGuard rules file at ${filePath}`);
  }

  const warnings: string[] = [];
  const lines = src.split(/\r?\n/);

  // Split into blocks separated by one or more blank lines. Each block is
  // either pure commentary (no rule lines — e.g. the file banner) or a
  // comment + the rule(s) it documents.
  const blocks: { lines: string[]; startLine: number }[] = [];
  let current: string[] = [];
  let currentStart = 1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      if (current.length > 0) {
        blocks.push({ lines: current, startLine: currentStart });
        current = [];
      }
      continue;
    }
    if (current.length === 0) currentStart = i + 1;
    current.push(line);
  }
  if (current.length > 0) blocks.push({ lines: current, startLine: currentStart });

  let fileHeaderComment: string | null = null;
  const sections: ProguardSection[] = [];

  for (const block of blocks) {
    const commentLines: string[] = [];
    const ruleLines: { text: string; lineNumber: number }[] = [];
    for (let j = 0; j < block.lines.length; j++) {
      const line = block.lines[j];
      const trimmed = line.trim();
      if (trimmed.startsWith("#")) {
        if (ruleLines.length === 0) {
          commentLines.push(trimmed.replace(/^#\s?/, ""));
        }
        // A comment appearing after a rule has already started in this block
        // (rare) is dropped rather than misattributed — not reported as a rule.
      } else {
        ruleLines.push({ text: line, lineNumber: block.startLine + j });
      }
    }

    if (ruleLines.length === 0) {
      // Pure-comment block. If it's the very first block in the file, treat
      // it as the file banner; otherwise it's dangling commentary with no
      // rule attached — surface it so nothing is silently dropped.
      const joined = commentLines.join("\n");
      if (sections.length === 0 && fileHeaderComment === null) {
        fileHeaderComment = joined;
      } else {
        warnings.push(
          `Comment-only block with no rule attached at line ${block.startLine} — not included in any section.`,
        );
      }
      continue;
    }

    const rules = splitIntoRules(ruleLines).map(parseRule);
    sections.push({
      comment: commentLines.length > 0 ? commentLines.join("\n") : null,
      rules,
    });
  }

  const ruleCount = sections.reduce((n, s) => n + s.rules.length, 0);

  return { filePath, fileHeaderComment, sections, ruleCount, warnings };
}

/**
 * Group raw rule lines into whole statements by brace depth, so a
 * `-keep ... { ... }` member block spanning multiple lines stays one rule
 * instead of being split line-by-line.
 */
function splitIntoRules(
  ruleLines: { text: string; lineNumber: number }[],
): { text: string; lineNumber: number }[][] {
  const out: { text: string; lineNumber: number }[][] = [];
  let current: { text: string; lineNumber: number }[] = [];
  let depth = 0;
  for (const line of ruleLines) {
    if (depth === 0 && current.length > 0) {
      out.push(current);
      current = [];
    }
    current.push(line);
    for (const c of line.text) {
      if (c === "{") depth++;
      else if (c === "}") depth--;
    }
  }
  if (current.length > 0) out.push(current);
  return out;
}

function parseRule(lines: { text: string; lineNumber: number }[]): ProguardRule {
  const raw = lines.map((l) => l.text).join("\n");
  const lineStart = lines[0].lineNumber;

  const firstLine = lines[0].text.trim();
  const directiveMatch = firstLine.match(/^-([\w,]+)/);
  const directiveParts = directiveMatch ? directiveMatch[1].split(",") : [];
  const directive = directiveParts[0] ?? "";
  const modifiers = directiveParts.slice(1);

  const braceStart = raw.indexOf("{");
  const braceEnd = raw.lastIndexOf("}");
  const members =
    braceStart !== -1 && braceEnd > braceStart
      ? raw.slice(braceStart + 1, braceEnd).trim()
      : null;

  const afterDirective = directiveMatch ? raw.slice(directiveMatch[0].length) : raw;
  const target = (braceStart !== -1 ? afterDirective.slice(0, afterDirective.indexOf("{")) : afterDirective)
    .trim()
    .replace(/;$/, "")
    .trim();

  return {
    raw,
    directive,
    modifiers,
    target: target.length > 0 ? target : null,
    members,
    lineStart,
  };
}
