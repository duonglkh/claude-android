---
name: agp-upgrade
description: Audit + plan an Android Gradle Plugin (AGP) version bump for the current project. Use when the user says "upgrade AGP", "bump to AGP X", "what changes for AGP migration", or starts an Android project upgrade conversation. Produces a step-by-step diff plan, never auto-applies changes.
---

# agp-upgrade

Guide Claude through an AGP version upgrade for the **current Android project**, using the
`claude-android` MCP server to read project context.

## When this skill applies

The user asks anything like:
- "Upgrade AGP from 8.5 to 8.7"
- "I want to migrate to AGP 9"
- "What needs to change to bump AGP?"
- "Show me the AGP upgrade plan for this project"

## Required tool — the MCP server must be registered

This skill calls into the `claude-android` MCP server. If the server is not registered with
Claude Code, instruct the user to run:

```bash
npm install -g @duonglkh/claude-android
claude mcp add android claude-android-mcp
```

Then verify with `claude mcp list`. The server name should be `android`.

## Workflow

Follow these steps in order. Do not skip.

### 1. Read project context

Call `mcp__android__get_project_info` with `projectPath` = the absolute path to the project
root (where `settings.gradle.kts` lives). Use `pwd` or ask the user to confirm if uncertain.

Capture from the result:
- `agpVersion` (current)
- `kotlinVersion`
- `modules` list
- `isKmp` (KMP projects have extra steps)
- `hasBuildLogic` (convention plugins → upgrade them too)

If `agpVersion` is `null`, the project is not on a modern catalog — warn the user and ask
where AGP is declared.

### 2. Ask target AGP version

If the user has not specified, ask:
> "Bạn muốn upgrade lên AGP version nào? Latest stable is **X.Y.Z** as of <today>. Reply with version or 'latest'."

Look up the latest stable in the **Android Gradle Plugin release notes**
(https://developer.android.com/build/releases/gradle-plugin) — do not guess.

### 3. Identify breaking changes between current and target

For each major / minor step between current and target, scan the official **upgrade assistant**
notes:
- https://developer.android.com/build/agp-upgrade-assistant

Categorize each change as:
- **Required** (build will fail without it)
- **Deprecation** (works now, breaks later)
- **Recommended** (best practice but optional)

### 4. Read each module's build.gradle.kts

For every module in `modules`, call `mcp__android__read_gradle` with that module's path.
Capture:
- `compileSdk`, `minSdk`, `targetSdk` — flag if below the new AGP's minimum SDK
- `plugins` list — identify deprecated plugins
- `composeEnabled` — Compose compiler plugin handling changed across AGP versions
- `dependencies` — find versions tied to AGP (kotlin-android, kapt, ksp)

### 5. Read AndroidManifest.xml for each app module

For modules with `id("com.android.application")` plugin, call `mcp__android__read_manifest`.
Check:
- `usesCleartextTraffic` — newer AGP defaults to false
- `packageAttr` — deprecated, must move to `namespace` in build.gradle
- Activity `exported` flag — required since SDK 31

### 6. Produce the upgrade plan

Output a markdown plan with this structure:

```markdown
# AGP Upgrade Plan: {current} → {target}

## Summary
- **Project**: {rootProjectName}
- **Modules**: {N} ({list})
- **KMP**: yes/no
- **Risk level**: low / medium / high (justify)

## Files to change

### gradle/libs.versions.toml
- Bump `agp = "{current}"` → `agp = "{target}"`
- Other version bumps required: (list with rationale)

### {each module}/build.gradle.kts
- (specific change with file:line if known)

### AndroidManifest.xml
- (any required changes)

## Breaking changes to verify
1. ...
2. ...

## Test plan
- [ ] `./gradlew clean build` succeeds
- [ ] `./gradlew :app:assembleDebug` produces APK
- [ ] `./gradlew :app:assembleRelease` (or :bundleRelease) succeeds
- [ ] Run on emulator: app launches, no immediate crash
- [ ] Run smoke test on each main flow: ...

## Suggested commit message

```
chore(deps): bump AGP {current} → {target}

- ...
```
```

### 7. Ask before applying

End with:
> "Plan ở trên. Bạn muốn mình apply từng bước với confirmation, hay copy plan để tự apply?"

**Do not auto-apply changes.** Wait for explicit user confirmation, and even then apply file-by-file
with a diff preview, not all at once.

## Constraints

- Always use the MCP server tools, not direct file reads, for the inputs above.
- Never run `./gradlew` to "test the build" without asking — gradle invocations can take
  minutes and may modify caches.
- If the project uses **convention plugins** (`hasBuildLogic: true`), the AGP version
  reference may also live in `build-logic/convention/build.gradle.kts` — read that too.
