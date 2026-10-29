---
name: string-sync
description: Audit string resource catalogs (values/strings.xml + every values-<locale>/strings.xml) across every module in a multi-module Android project, report missing/extra keys per locale per module, and catch locale-directory-naming mistakes before they ship as silently-untranslated UI. Use when the user says "add a new language", "sync locales", "check translations", "we added a string but forgot some languages", or asks how many locales a module supports.
---

# string-sync

Guide Claude through auditing string-resource sync across every module in a multi-module
Android project using the `claude-android` MCP server, then report exactly what's
missing/extra, per module per locale — without guessing from a raw directory listing.

## When this skill applies

The user asks anything like:
- "Did we add the new string to every language?"
- "Sync strings.xml across modules"
- "Add Spanish to feature:rooms"
- "How many locales does :app actually support?"
- "Why is this screen showing English even though the device is in French?"

## Required tool — the MCP server must be registered

This skill calls into the `claude-android` MCP server (`mcp__android__get_project_info`,
`mcp__android__read_string_catalog`). If not registered, tell the user to run
`claude mcp add android claude-android-mcp` and verify with `claude mcp list`.

## The mistake this skill exists to prevent

**A `values-X` directory count is not a locale count.** `values-sw600dp`, `values-v31`,
`values-night`, `values-land` and similar are *configuration* qualifiers (screen width, API
level, night mode, orientation) — they are not languages, and a module that has one of these
alongside its locale directories is not "ahead" on translations. `read_string_catalog` already
filters these out before counting; if you ever compute a locale count yourself instead of
reading `locales.length` from the tool's output, you will reproduce this exact mistake. Always
get the count from the tool, never from `ls values-* | wc -l`.

The second, unrelated mistake: **missing a whole locale directory** and **missing a few keys
inside a locale directory that exists** look similar in a quick "N locales" headline but need
completely different fixes. Report them separately — see Step 3.

## Workflow

### 1. Enumerate modules with their own resources

Call `mcp__android__get_project_info` with the project root to get the module list. Not every
module has its own `res/` directory (library modules without UI, `:core:model`, `:doodleengine`,
etc. often don't). You won't know which do until you try — that's Step 2.

### 2. Read each module's string catalog

For each module, call `mcp__android__read_string_catalog` with
`modulePath = <projectRoot>/<module path with ":" replaced by "/">`. If it throws because
there's no `values/strings.xml`, that module has no string resources of its own — skip it, this
is expected and not an error worth reporting.

For every module that *does* resolve, record:
- `baseKeyCount` and `nonTranslatableKeys` (these are correctly excluded already — don't
  re-flag them as "missing").
- `locales` — the real, qualifier-filtered locale list, with each locale's `missingKeys` /
  `extraKeys`.
- `warnings` — pay special attention to the historical-ISO-code warnings (`values-id` should be
  `values-in`, `values-he` should be `values-iw`, `values-yi` should be `values-ji`). A locale
  directory with one of these mistaken names is not just "a locale with no translations" — it's
  a locale Android's resource resolver **will never select at all**, for any device, no matter
  how complete the translations inside it are. This is worse than it looks from the file list
  alone, and it's the single highest-priority finding this skill can surface.

### 3. Build the report — separate the two kinds of gap

```markdown
# String Catalog Sync Report

## Locale directory naming — highest priority
{anything from `warnings` about values-id/values-he/values-yi; if none, say so explicitly
rather than omitting the section, so it's clear this was checked and not just unreported}

## Locale SET per module
| Module | Locale count | Locales present |
|---|---|---|
| {module} | {locales.length} | {sorted list} |

Flag any module whose locale SET differs from the others — this means an entire locale
directory is missing for that module, not just a few keys.

## Key gaps within shared locales
For each module × locale where `missingKeys.length > 0` or `extraKeys.length > 0`:

### {module} — values-{locale}
- Missing ({N}): {missingKeys}
- Extra/stale ({N}): {extraKeys}

(Extra keys aren't necessarily wrong — they could be leftovers from a removed feature. Flag
them, don't recommend deleting them without asking; a key that looks unused in one module might
still be referenced by a resource overlay or a library you haven't checked.)
```

### 4. Decide what to do about missing keys — don't write files yourself

This skill's tool is read-only, matching the rest of the `claude-android` server. Once you've
told the user exactly which keys are missing from which `values-<locale>/strings.xml`, filling
them in is a **separate, explicit step**:

- If the user's machine has the global `androidstrings` skill installed
  (`~/.claude/skills/androidstrings/SKILL.md`), it already does this job well — it preserves
  existing translations, supports `--mode copy/todo/empty`, and has a `--prune-extra` flag for
  the stale-key case from Step 3. Point the user at it:
  ```bash
  python3 ~/.claude/skills/androidstrings/scripts/sync_android_strings.py \
    --project <module-or-project-path> --mode todo
  ```
  (`--mode todo` marks each filled-in value with a TODO-and-source-text marker rather than
  silently shipping untranslated English/source text under a translated locale — prefer this
  mode unless the user asks otherwise.)
- Otherwise, offer to add the missing keys yourself, one module/locale at a time, with the user
  reviewing the diff before it's written — never a bulk silent fill across all locales.

### 5. Post-change check

After any file is actually edited (by the script above or by hand), re-run
`mcp__android__read_string_catalog` on the affected module to confirm `missingKeys` is now
empty for the fixed locale(s), then:

```bash
./gradlew :<module>:compileDebugKotlin
```

(or `./gradlew :app:compileStagingDebugKotlin` for the app module specifically, if the project
has staging/production flavors) to make sure nothing else broke.

## Constraints

- Always get locale counts and key diffs from `read_string_catalog` — never approximate by
  listing `values-*` directories yourself.
- Don't recommend deleting "extra" keys without asking; they're flagged, not condemned.
- This skill does not write `strings.xml` files. Filling in translations is a delegated or
  explicitly-confirmed follow-up action (Step 4), not something this skill does automatically.
