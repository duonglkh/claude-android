---
name: r8-audit
description: Audit an app module's ProGuard/R8 keep rules for redundant, overly broad, or subsuming rules, and separate those from rules that are intentional and already justified. Use when the user says "audit proguard", "check r8 rules", "why is my app so big", "can I remove this keep rule", or starts a code-shrinking conversation. Produces a report with a recommendation per rule, never deletes or edits the rules file, and asks before anything that isn't obviously safe.
---

# r8-audit

Guide Claude through auditing one app module's ProGuard/R8 rules using the `claude-android`
MCP server, then produce a per-rule recommendation report. **This skill never edits the rules
file.** Removing or narrowing a keep rule is a correctness risk (a wrongly-removed rule can
make a release build crash only in production, after obfuscation, in a place no debug build
ever exercises) — the cost of a wrong "it's safe to delete" call is much higher than the cost
of asking.

## When this skill applies

The user asks anything like:
- "Audit the ProGuard rules in :app"
- "Can I delete this keep rule?"
- "Why does minification keep breaking X"
- "Reduce app size / shrink more aggressively"

## Required tools — the MCP server must be registered

This skill calls into the `claude-android` MCP server (`mcp__android__read_gradle`,
`mcp__android__read_proguard_rules`). If not registered, tell the user to run
`claude mcp add android claude-android-mcp` and verify with `claude mcp list`.

## The one rule that matters more than any heuristic

**A keep rule that looks like the worst possible anti-pattern by every rule of thumb below can
still be exactly correct.** A package-wide `-keep class com.example.app.navigation.** { *; }`
is the single most expensive shape of rule there is — and it can also be the one line standing
between a release build and a `Route` object that silently comes back empty after process
death, because Java serialization reads fields by reflection and R8 doesn't know that. The
giveaway is the comment immediately above the rule, which is exactly why
`mcp__android__read_proguard_rules` returns each rule paired with the comment that precedes it.
**Read that comment before judging the rule by its shape.** If a rule has a comment that names
a concrete file:line and a concrete failure mode, your job shifts from "is this redundant" to
"does the code at that file:line still do what the comment says" (see Step 4).

## Workflow

### 1. Find the module and its rules file

Call `mcp__android__read_gradle` with the app module's path. The `release` (or whichever build
type has `isMinifyEnabled = true`) build type declares `proguardFiles(...)`. Take every quoted
argument that is **not** inside a `getDefaultProguardFile(...)` call — those are project files,
resolved relative to the module directory (`getDefaultProguardFile("proguard-android-optimize.txt")`
is an AGP-bundled file, not a project file; skip it, you can't read or usefully audit it).

If `read_gradle`'s `warnings` mentions a build-logic convention-plugin fallback for this
module, that's unrelated to this skill — ignore it here.

### 2. Read the rules

Call `mcp__android__read_proguard_rules` with the absolute path to each project rules file
found in Step 1. The result is a list of **sections** — each section is a comment (if any)
plus the rule(s) it documents. Treat `section.comment` as the single most important signal
you have. A rule with no comment at all is a yellow flag on its own: it's either genuinely
obvious, or nobody recorded why it exists, which is itself worth surfacing in the report.

### 3. Classify each rule

Work through the rules **in this order** — stop analyzing a rule as soon as an earlier category
applies:

1. **Redundant library rule.** Rules that re-declare what a modern library already ships as
   consumer ProGuard rules are always safe to flag for removal, *regardless of any comment* —
   AndroidX, Kotlin/Kotlinx stdlib, Compose, Room, Hilt, modern Gson (2.11+) or Retrofit (2.9+)
   rules targeting the library's own packages (`-keep class androidx.** { *; }`,
   `-keep class kotlinx.** { *; }`, blanket `-keep class retrofit2.** { *; }`, etc.) are almost
   never needed anymore. If `~/.claude/skills/r8-analyzer/references/REDUNDANT-RULES.md` exists
   on this machine, use it as the authoritative list of known-redundant library patterns —
   it's more complete than this skill's summary. If it's not installed, fall back to: any
   `-keep` targeting a library's own top-level package with no project-specific class name is
   suspect.
2. **Global optimization killers.** `-dontshrink`, `-dontoptimize`, `-dontobfuscate` at the top
   level disable R8 for the *entire app*. Always flag these for removal/narrowing — there's no
   legitimate reason to keep them project-wide in a release build; if something specific needs
   protecting, that's what targeted keep rules are for.
3. **Everything else** — project-specific rules. For each one:
   - Does `section.comment` name a concrete file, function, or failure mode? → go to Step 4.
   - No comment, and the target matches a broad shape (whole package wildcard `**`, or a
     class-and-members `{ *; }` keep with no narrower member spec)? → flag as
     **needs-justification**: recommend the user (or a follow-up session with repo access to
     actually search the code) verify whether a narrower rule would do, using
     `~/.claude/skills/r8-analyzer/references/REFLECTION-GUIDE.md` if present. Do not recommend
     deleting it outright — absence of a comment is not evidence the rule is unused, only that
     nobody wrote down why.
   - No comment, narrow target (specific class, specific method signature)? → low priority,
     usually fine as-is.

### 4. Verify comments that make a concrete claim

If a comment names a specific file and line (e.g. "navigation/Route.kt — every route implements
Serializable"), that claim can go stale — code moves, classes get renamed, the reflection call
site gets refactored away. If you have access to the project source, spend the time to check:
does the named file still do what the comment says? A stale "do not remove, this breaks X"
comment that no longer matches the code is worth telling the user about even though the
practical recommendation (don't touch it without more certainty) stays the same.

### 5. Check for an explicit "don't touch" marker before recommending ANYTHING

Before finalizing any removal/narrowing recommendation, check whether the project's own
`CLAUDE.md` (root, or the module's) marks the rules file — or ProGuard/R8 config in general —
as something not to change without asking. If it does, **the report still lists your analysis,
but every recommendation becomes a question, not an instruction**: "rule X looks narrowable to
Y per the hierarchy below, but this file is marked as ask-before-touching — confirm before I (or
you) change it." Treat an explicit project rule as higher authority than any heuristic in this
skill.

### 6. Rank by impact, using the same hierarchy r8-analyzer uses

For rules that reach this step (project-specific, no red flag from Steps 3-5 blocking a
recommendation outright), rank by how much optimization the rule's *shape* blocks — broadest to
narrowest:

1. Package-wide wildcard with full member keep (`-keep class com.example.**.* { *; }`)
2. Class-and-all-members keep with no modifiers (`-keep class X { *; }`)
3. `-keepclassmembers` with a wildcard member spec
4. `-keep,allowobfuscation` / `-keep,allowshrinking` (keeps the class but allows some optimization)
5. Class-name-only keep (no member spec) — R8 can still strip unused members
6. Narrow, specific member keep (exact method/field signature)

If `~/.claude/skills/r8-analyzer/references/KEEP-RULES-IMPACT-HIERARCHY.md` is installed, prefer
its wording — it's more detailed than this list.

### 7. Produce the report

```markdown
# R8 Keep Rule Audit: {module}

## Summary
- **Rules file(s)**: {paths}
- **Total rules**: {N}
- **Flagged redundant (library-covered)**: {N} — safe to remove
- **Flagged global optimization killer**: {N}
- **Needs justification (broad + no comment)**: {N}
- **Protected by project policy — ask before touching**: {N}
- **Fine as-is**: {N}

## Per-rule findings

### `{rule.raw}` (line {lineStart})
- **Comment**: {section.comment, or "none"}
- **Category**: {one of the above}
- **Recommendation**: {remove / narrow to ___ / keep as-is / ask user — do not act}
- **Why**: {one or two sentences}

(repeat per rule)
```

### 8. Ask before applying anything

End with:
> "Audit ở trên. KHÔNG có rule nào bị xoá/sửa — mình chỉ phân tích. Bạn muốn áp thay đổi nào
> trong danh sách trên không? Nếu có, nói rõ rule nào, mình sẽ sửa từng rule một kèm diff, không
> làm hàng loạt."

**Never edit the rules file as part of this skill.** If the user asks you to apply a specific
removal after reviewing the report, that's a separate, explicit, one-rule-at-a-time action —
not something this skill does on its own.

## Constraints

- Always use `mcp__android__read_proguard_rules` to read the file — don't grep it directly;
  the tool's section/comment pairing is the whole point.
- Never recommend removing a rule solely because its shape matches a "bad pattern" — a
  justifying comment, or a project policy marking the file as protected, overrides the shape
  every time.
- Never run `./gradlew` to "check app size before/after" without asking — a release build with
  minification can take minutes.
