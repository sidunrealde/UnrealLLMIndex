---
name: unreal-implement
description: Add or change a feature in an Unreal C++ project the way the project already does things. Use when writing a new actor, component, subsystem, widget, ability, interface or function, overriding an engine function, adding input, replication or a delegate, or any change that touches Unreal classes, even a small one.
argument-hint: What to build
---
# Implement a change in Unreal C++

Most mistakes in Unreal C++ come from remembering an API from another engine version, or from missing a pattern the project already has. The unreal-llm-index tools answer both, so look things up before writing, and load the tools first if they aren't listed yet.

## 1. Understand

1. Call `get_index` for the modules, engine version and plugins, then `recall` for the area. Follow recorded decisions; if one is in the way, say so and ask.
2. Find the one or two closest things in the project with `find_symbol` or `search_code`, and read them. Copy their structure, naming, logging and module layout.
3. If the request leaves open something that changes the design, such as who owns the state, whether it replicates or whether designers edit it, ask now.

## 2. Check every engine API you will use

For each engine class, function or macro:
- `read_symbol` with scope `engine`. Use the exact signature, constness and specifiers it shows. If nothing is found, the API doesn't exist in this engine version, whatever you remember.
- If it's marked `UE_DEPRECATED`, use the replacement the message names. Only `read_symbol` shows this, not `find_symbol`.
- For a virtual you override, read the engine's implementation to see what `Super::` does, and whether it must come first or last.
- Note the module in the path, such as `Engine/Source/Runtime/UMG`. If `get_module_outline` for your module doesn't list it as a dependency, add it to the `.Build.cs`. If it's in a plugin, check `list_plugins` and enable the plugin in the `.uproject` too.

## 3. Plan

State the plan in a few lines: files to add or change, the base class and why, module changes, and what you won't do. When changing code that already exists, run the steps of the `unreal-impact` skill first.

## 4. Write

Things that compile and then fail:
- A `UObject` pointer kept as a member needs `UPROPERTY()`, preferably as `TObjectPtr`, or it can be garbage collected.
- The `.generated.h` include comes last, and every `UCLASS` or `USTRUCT` has `GENERATED_BODY()`.
- A function bound with `AddDynamic` or `BindUFunction` needs `UFUNCTION()`.
- A replicated property needs `GetLifetimeReplicatedProps` with `Super::` and a `DOREPLIFETIME`.
- Call `Super::` in `BeginPlay`, `EndPlay`, `Tick`, `PostInitializeComponents` and similar, unless the engine code shows otherwise.
- Constructors run for class default objects too. `GetWorld()` and gameplay calls belong in `BeginPlay` or later.
- Types used by other modules need the module's `_API` macro and a header in `Public`.

## 5. Check

1. Read back the files you changed. The index updates itself, so `find_symbol` should now find your new symbols with their definitions.
2. For anything you renamed or removed, `find_references` should return nothing.
3. Build if there is a way to, and fix errors with the `unreal-build-fix` skill. If you can't build, say that it hasn't been compiled.

Finish with what changed, what to set up in the editor, and how to test it. Save a decision with `remember` only if someone would otherwise have to work it out again.
