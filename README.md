# Unreal LLM Index

**Let any LLM in VS Code chat, or Claude Code, understand your Unreal Engine C++ project: your code, the engine it runs on, and every engine and Fab plugin.** It works with hosted models and with models you run yourself.

An Unreal project is far bigger than any context window. UE 5.8's engine source alone is about 83,000 files, over 200 million tokens. Unreal LLM Index gives the model a compact map of your project and tools to fetch exactly the class, function or lines it needs, wherever they are. It also keeps what you and the model worked out, so the next session doesn't start from zero.

## What you get

- **Your project, the engine and its plugins, all searchable.** Find a class, read a function's declaration and body, outline a file or module, or search the code. This covers your project, the engine version it uses, engine plugins, and Marketplace/Fab plugins.
- **Where things are used.** `find_references` and `callers` show who calls a function, where a delegate is bound, and which classes override a method. They understand Unreal patterns such as `AddDynamic`, `BindAction`, `Super::` and `_Implementation`.
- **Project memory.** Decisions, facts, gotchas and open tasks are saved as small notes next to your `.uproject` and shared through your repo. Each note is linked to the code it's about, shown whenever that code is read, and flagged when that code changes.
- **Skills and workflows to install.** Ready-made procedures for common Unreal tasks, for VS Code chat and Claude Code. Install them into your project and commit them for your team.
- **An evaluation kit.** Ask your model a set of questions about your project and get a report: what passed, which tools it used, how long it took, and how big the prompts got. Compare models, settings and versions on the same questions.
- **Built for Unreal.** The parser understands `UCLASS`, `UFUNCTION`, `UPROPERTY`, `*_API` macros, delegates, modules and plugins. Results rank the modules and plugins your project actually uses first.

## Works with VS Code chat, Claude Code, and any model

- **Agent mode:** the tools appear in the chat's tools picker automatically.
- **The Unreal agent:** pick **Unreal** in the agent list for a mode set up with the tools and how to use them.
- **`/unreal-save` and `/unreal-memory`:** save a conversation to project memory, or see what's in it.
- **Claude Code:** run **Unreal LLM Index: Set Up Claude Code** once per project.

The `@unreal` chat participant still works in VS Code's Local harness but is deprecated; see [the user guide](docs/USER_GUIDE.md#unreal-deprecated).

Use a Copilot model, or add your own. For example, add a self-hosted Qwen served by vLLM as a **Custom Endpoint** model. Lookup tools are read-only and run without confirmation prompts.

## Skills

Run **Unreal LLM Index: Install Skills and Workflows**, then type `/` and the name in chat, or just describe the task.

| Skill | Use it to |
|---|---|
| `/unreal-impact` | Find out what breaks before you change something |
| `/unreal-implement` | Add a feature the way the project already does things |
| `/unreal-review` | Find bugs the compiler doesn't catch |
| `/unreal-build-fix` | Fix compiler, linker and header tool errors |
| `/unreal-crash` | Find the cause of a crash from its callstack |
| `/unreal-upgrade` | List what an engine upgrade breaks or deprecates |
| `/unreal-onboard` | Learn how the project is built |
| `/unreal-memory-check` | Check project memory against the code |

Claude Code also gets three workflows that run several agents on a large task: `/unreal-deep-review`, `/unreal-upgrade-audit` and `/unreal-map-project`. See [the user guide](docs/USER_GUIDE.md#13-skills-and-workflows).

## Getting started

1. Install the extension and open a folder that contains a `.uproject`.
2. The project is indexed right away. The engine is indexed in the background the first time, in about 15 seconds to a minute, and kept up to date after that. To update it yourself, click **LLM Index** in the status bar and choose **Update index**.
3. In chat, pick the **Unreal** agent and ask something like "How does `ACharacter::Jump` reach `UCharacterMovementComponent`?"
4. Optional: install the skills, and set up Claude Code, from the same status bar menu.

**Updating from 0.5?** The MCP server has a new name and `@unreal` is deprecated. See [what to do](docs/USER_GUIDE.md#updating-from-05).

Requires VS Code 1.138 or later and a chat model that supports tool calling. Windows, macOS and Linux; the engine is found through the Epic launcher, the registry, or a source build's registration.

## Learn more

- **[User guide](docs/USER_GUIDE.md):** setup, connecting your own model, every tool and command, memory, references, the evaluation kit, and troubleshooting.
- **[Design](docs/DESIGN.md):** how it works and why it's built this way.
- **[Changelog](CHANGELOG.md)**

Unreal Engine and Fab are trademarks of Epic Games. This extension is not affiliated with Epic Games. MIT License.
