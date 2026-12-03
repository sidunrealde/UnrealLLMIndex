---
name: unreal-impact
description: Find out what breaks before changing Unreal C++ code. Use before renaming, removing, moving or changing the signature, type or behavior of a function, property, class, delegate or interface, and whenever someone asks what uses something, whether it is safe to change, or what depends on it.
argument-hint: The symbol and the change you plan
---
# What would this change break?

Work from the unreal-llm-index tools, and load them first if they aren't listed yet. Don't change code in this skill; end with a report.

1. **Pin down the symbol.** Call `find_symbol`, then `read_symbol` with the qualified name (`AMyActor::Fire`, not `Fire`), because short names match unrelated classes. If several symbols fit, ask which one is meant.
2. **Find out who owns the signature.** If the function overrides something, read the base declaration. When the engine or a plugin declares it, the signature can't change in this project; say so and look at behavior only.
3. **Collect uses.** Call `find_references` with scope `project`. Use scope `all` if the symbol is an override or is bound to an engine delegate, because then the engine calls it. Read each hit listed as possibly unrelated and decide whether it counts.
4. **Follow the callers.** Call `callers` with depth 2 for functions. The question is whether a caller relies on what changes: return value, side effects, order, thread, or the object staying alive.
5. **Check what the index can't see.** Look at the symbol's macros:
   - `BlueprintCallable`, `BlueprintPure`, `BlueprintAssignable`, `BlueprintReadWrite`, `BlueprintNativeEvent`, `BlueprintImplementableEvent`, `EditAnywhere` and similar: Blueprints and assets may use it. Renaming needs a redirect under `[CoreRedirects]` in `Config/DefaultEngine.ini`, with the module name and the class name without its prefix, such as `+FunctionRedirects=(OldName="/Script/MyGame.MyActor.Fire",NewName="/Script/MyGame.MyActor.Shoot")`. `PropertyRedirects`, `ClassRedirects`, `StructRedirects` and `EnumRedirects` work the same way. A redirect doesn't repair a changed signature or return value.
   - `UPROPERTY` on anything saved, `SaveGame` or `Config`: a rename or type change loses stored values without a redirect.
   - `Replicated`, `ReplicatedUsing`, `Server`, `Client`, `NetMulticast`: clients and servers must be built together.
   - Names used as text: call `find_references` with `include_text` true, and `search_code` for the bare name, to find `FindFunction`, `GET_FUNCTION_NAME_CHECKED`, timers and `TEXT("...")`.
6. **Check module boundaries.** A symbol in a `Public` folder with an `_API` macro can be used by other modules and plugins. `get_module_outline` shows what a module depends on.
7. **Read the notes.** Call `recall` with `about` set to the symbol. A decision recorded there can rule the change out.

Report in this form, leaving out empty parts:

```
Verdict: safe | safe with the changes below | risky, because ...
Must change: file:line - what and why
Check by hand: file:line or asset type - what might depend on it
Not covered: what the index can't see here
Order of work: the smallest sequence that keeps the project building
```

Give a file and line for every claim. "No references found" means none in C++; say that rather than "unused".
