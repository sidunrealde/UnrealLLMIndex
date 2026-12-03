---
name: unreal-onboard
description: Learn how an Unreal project is built and save the result to project memory so later sessions start from it. Use when starting on an unfamiliar Unreal project, when project memory is empty, or when asked for an overview of the architecture, the main systems, or how things fit together.
argument-hint: An area to focus on (optional)
---
# Learn this project

The goal is knowledge that isn't obvious from names: why things are where they are, what starts what, and what to watch out for. Read outlines first and code only where the outline leaves a real question, so a large project fits in your context.

1. **Start.** Call `get_index`, then `recall` with limit 50. Don't repeat what is already known.
2. **Find the spine.** These decide how a game starts and who owns what, so look for project classes derived from them with `search_code`, such as `: public AGameModeBase`: game instance, game modes, game state, player controllers, player states, pawns and characters, subsystems, HUD and widgets, save games, module startup classes.
3. **Go through the modules**, the ones others depend on first. Use `get_module_outline`, with `filter` for large ones. For the two or three classes that matter most in each, read the header with `get_file_outline`, and the functions that start things with `read_symbol`.
4. **Find the connections.** For the main delegates, interfaces and subsystem getters, call `find_references` to see who talks to whom. Trace one complete path, such as from input to effect, with `callers`.
5. **Find the conventions.** How are logging, settings, data assets, input, replication and errors handled? Two examples from different modules make a convention; one is just an example.
6. **Plugins.** Use `list_plugins` for the enabled plugins that the code really uses. Say what each is for.

Write the overview for someone who starts tomorrow: what the game does as far as code shows, the modules and their jobs, how it starts, the main systems and how they connect, conventions, and risks. Cite file and line. Mark what you inferred rather than read.

Then propose up to ten notes for project memory, each one or two sentences, with its kind and what it's about. Leave out what a single lookup would show. When the user agrees, save each with `remember`, attached to its symbols.

In Claude Code, you can offer the `unreal-map-project` workflow for a project with many modules. It runs many agents, so start it only if the user agrees.
