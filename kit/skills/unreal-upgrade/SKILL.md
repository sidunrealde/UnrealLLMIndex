---
name: unreal-upgrade
description: Check what an engine upgrade breaks in an Unreal C++ project and fix it. Use when moving to another Unreal Engine version, when the project's engine and the installed engine differ, when asked about deprecated APIs, or when code written for an older engine no longer compiles.
argument-hint: The engine version to move to
---
# Upgrade to another engine version

The check works because the index describes the engine you're moving to. Code that worked before is compared with what that engine really declares.

1. **Confirm the target.** `get_index` shows the engine the project asks for and the engine that is indexed. If the indexed engine isn't the target, stop and ask the user to run **Unreal LLM Index: Select Engine…**, or to pass `--engine` to the server, and wait for indexing. Comparing with the wrong engine gives wrong answers.
2. **Check plugins.** Use `list_plugins` and the `Plugins` list in the `.uproject`. Anything the project enables that isn't found has been removed, renamed or not installed for this version.
3. **Check module dependencies.** For each project module, `get_module_outline` lists dependencies. Confirm each engine module with `find_symbol` or `get_module_outline`.
4. **Check classes, module by module.** For each class:
   - Its engine base classes still exist (`find_symbol`, scope `engine`).
   - Each `override` still matches. Compare with `read_symbol` of the base function: parameters, `const`, return type. The compiler reports these, but knowing all of them at once shows the size of the work.
5. **Check engine calls.** Collect the engine functions and properties the code uses, starting with the ones used most. For each, `read_symbol` with scope `engine`, because `find_symbol` shows that something exists but not that it's marked `UE_DEPRECATED`. Include inherited members that are used without a prefix, such as properties set in a constructor. Property access that is deprecated or became private is common: look for a getter and setter.
6. **Check includes.** A header that moved shows up when `find_symbol` gives another path than the include.

Record each problem once, with all the places it occurs (`find_references` or `search_code`):

| Symbol | Was used as | In the target engine | Places | Fix |
|---|---|---|---|---|

Sort into **breaks the build**, **deprecated** (with the version from the macro, because it's removed a version or two later) and **behaves differently**. Only list the last kind when you read code or a comment that shows it.

Report before changing anything. When asked to fix, go in the order plugins and modules, then base classes and overrides, then calls, then deprecations, and build after each group if you can. After the upgrade builds, save what isn't obvious with `remember`; a report alone doesn't belong in memory.

In Claude Code, you can offer the `unreal-upgrade-audit` workflow for a project too large to read whole. It runs many agents, so start it only if the user agrees.
