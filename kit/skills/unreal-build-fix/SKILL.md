---
name: unreal-build-fix
description: Fix Unreal C++ build failures. Use when compiling, linking, Unreal Header Tool, Unreal Build Tool or a module fails to load, for errors such as C1083, C2039, C2065, C3668, LNK2001, LNK2019, "cannot open include file", "unresolved external symbol", "does not override", "unrecognized type", deprecation warnings, or a pasted build log.
argument-hint: The errors or build log
---
# Fix an Unreal build

Work from the first error. Later ones are often caused by it, so group errors by cause before fixing anything. Don't guess at an API or a module; the unreal-llm-index tools know the engine that is actually installed. Load them first if they aren't listed yet, and look each cause up before you edit.

| Error | Look up | Usual cause and fix |
|---|---|---|
| C1083, cannot open include file `X.h` | `find_symbol` for the type in the header | The module that owns the header isn't in the `.Build.cs`, or the header moved. The include path is relative to the module's `Public` or `Classes` folder. |
| LNK2019 or LNK2001, unresolved external | `find_symbol`, then `read_symbol` | See below. |
| C2039, not a member; C2065, undeclared | `get_file_outline` of the class's header with `type` set to the class | Renamed, removed, or missing include in this engine version. Look for the replacement among the members. |
| C3668, override doesn't override; C2555 | `read_symbol` of the base function | Signature or constness changed. Copy the base declaration exactly. |
| C2664, C2660, wrong arguments | `read_symbol` of the called function | The signature differs in this engine version. |
| C4996, deprecated | `read_symbol` of the deprecated symbol | The `UE_DEPRECATED` message names the replacement. Check that it exists with `read_symbol`. |
| Unreal Header Tool: unrecognized type, must be last include, and similar | `read_lines` at the reported line | Missing `USTRUCT` or `UENUM`, unsupported type in a `UFUNCTION`, `.generated.h` not last, missing `GENERATED_BODY()`. |
| Plugin or module could not be loaded | `list_plugins`, `get_module_outline` | Plugin not enabled in the `.uproject` or `.uplugin`, or a dependency is missing. |

**Unresolved externals** have four causes. Check them in this order:
1. **Declared but never defined.** `find_symbol` shows a declaration with no `→` link to a definition. Compare the two signatures in the project.
2. **The module isn't a dependency.** The path shows the owner, such as `Engine/Source/Runtime/UMG`. `get_module_outline` of your module lists what it depends on.
3. **Not exported.** The class or function has no `_API` macro, so other modules can't link it. For engine code, find an exported way to do the same thing.
4. **Only built for the editor.** The owner is under `Developer` or `Editor`, or the code is inside `#if WITH_EDITOR`.

Add a dependency as `Private` unless your public headers include its types. The index doesn't search `.Build.cs` files, so open the file itself to edit it.

Make the smallest fix for each cause, then build again if you can. Report each cause once, with the errors it explains and what you changed. Say which fixes are unverified if you couldn't build. If the cause would trap someone again, save it with `remember` as a gotcha.
