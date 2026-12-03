---
name: unreal-review
description: Review Unreal C++ changes for bugs the compiler doesn't catch, such as garbage collection, missing Super calls, replication, delegate lifetime, module boundaries and broken callers. Use when asked to review a diff, branch, commit, pull request or file in an Unreal project, or before committing Unreal C++ work.
argument-hint: A branch, commit or files (default is uncommitted changes)
---
# Review Unreal C++ changes

Report mistakes that would change behavior, with proof. Leave style alone unless it goes against a recorded decision. Use the unreal-llm-index tools for lookups, and load them first if they aren't listed yet; text search finds neither engine code nor what a base class does.

1. **Get the change.** Use what the user named, otherwise `git diff HEAD` and new files, otherwise the last commit. List the functions, properties and classes it touches.
2. **Get the context.** Call `get_index`, then `recall` with `about` set to the main class of each changed file. Read changed functions whole with `read_symbol`; a diff hides the code around it.
3. **Check who depends on it.** For each function or property whose signature, meaning or timing changed, call `find_references`. A caller the diff didn't update is the most valuable thing to find.
4. **Check engine calls.** For each engine function the change starts to use or overrides, `read_symbol` with scope `engine` to confirm the signature, what `Super::` does, and that it isn't marked `UE_DEPRECATED`.
5. **Go through the list**, for changed code only. Write the result down before any finding, one line for each heading, with a verdict for every place in the change that it applies to. A heading without places or verdicts hasn't been checked:
   ```
   Lifetime: Target - UPROPERTY, ok; HitTimer - bound to this actor, ok; Marker - raw pointer, no UPROPERTY
   Framework: BeginPlay - calls Super, ok; EndPlay - no Super
   Modules: NiagaraComponent.h - module Niagara, not a dependency; GameFramework/Actor.h - module Engine, ok
   ```
   - **Lifetime:** every `U...*` or `A...*` member (`UPROPERTY`?); lambdas, timers and async tasks that capture `this` or raw pointers; delegates bound without being unbound; objects used after `Destroy`.
   - **Framework:** every overridden function (does it call `Super::`?); gameplay or `GetWorld()` in constructors; `Tick` left on without need; work in `BeginPlay` that depends on another actor's `BeginPlay`.
   - **Reflection:** every `AddDynamic` target (`UFUNCTION`?); renamed `UPROPERTY`, `UFUNCTION` or `UENUM` entries without a redirect; types Blueprints can't use.
   - **Networking:** every replicated property (in `GetLifetimeReplicatedProps`?); state changed on clients; server calls without validation; `OnRep` functions that the server also needs.
   - **Modules:** every new include: the path that `find_symbol` gives for its main type names a module, and `get_module_outline` has to list that module as a dependency of yours; editor-only modules in runtime code, public headers that expose private dependencies, missing `_API`.
   - **Cost:** allocation, `FindObject`, `GetAllActorsOfClass` or string work on every frame.
6. **Try to disprove each finding** before reporting it. Read the code that would make it wrong, such as a base class that already does it or a caller that checks first. Drop what you can't support.

Report findings by severity, most severe first:

```
[high|medium|low] file:line - what goes wrong, and when
  Why: the code or engine rule that shows it (file:line)
  Fix: the smallest change
```

Then the lines from step 5, and one line on what you couldn't check, such as Blueprints or a build. If there is nothing to report, say so.

In Claude Code, you can offer the `unreal-deep-review` workflow for a change too large to read whole. It runs many agents, so start it only if the user agrees.
