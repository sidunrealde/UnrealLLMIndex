# Unreal LLM Index user guide

This guide covers everything the extension does and how to get the most from it with your own model. For how it works inside, see the [design document](DESIGN.md).

- [1. Getting started](#1-getting-started)
- [2. Connecting your model](#2-connecting-your-model)
- [3. Asking questions in chat](#3-asking-questions-in-chat)
- [4. The engine and plugins](#4-the-engine-and-plugins)
- [5. Finding references and callers](#5-finding-references-and-callers)
- [6. Project memory](#6-project-memory)
- [7. The evaluation kit](#7-the-evaluation-kit)
- [8. Tools reference](#8-tools-reference)
- [9. Files the extension creates](#9-files-the-extension-creates)
- [10. Settings and commands](#10-settings-and-commands)
- [11. Command line](#11-command-line)
- [12. Claude Code](#12-claude-code)
- [13. Skills and workflows](#13-skills-and-workflows)
- [14. Troubleshooting](#14-troubleshooting)

## 1. Getting started

**Requirements**
- VS Code 1.138 or later.
- A chat model that can call tools, either a Copilot model or your own (see [section 2](#2-connecting-your-model)).
- An Unreal Engine C++ project. Any engine version works, as long as the engine is installed on the machine.

**First run.** Open a folder that contains a `.uproject`. The extension then:
1. **Indexes your project** in a fraction of a second, and keeps the index up to date as you edit.
2. **Finds the engine** your project uses, from `EngineAssociation` in the `.uproject`.
3. **Indexes the engine in the background** with a progress notification. This covers the engine source, every engine plugin, and Marketplace/Fab plugins installed in the engine. It takes about 15 seconds to a minute the first time, and the index is shared by every project on that engine.
4. **Registers the tools** with VS Code chat and adds the **Unreal** agent and the `/unreal-save` and `/unreal-memory` commands. For Claude Code, see [section 12](#12-claude-code).

**The status bar.** The **LLM Index** item shows the state:
- **LLM Index** with a book icon: everything is indexed.
- **LLM Index 42%** with a spinning icon: the engine is being indexed.
- **LLM Index: engine not indexed** with a warning icon and background: the engine has no database yet, so engine lookups are off. Click it and choose **Update index**.

Hover over it for symbol counts and when the engine was last indexed. Click it for the actions menu:
- **Update index:** parses the project again, and updates the engine database, or creates it if it doesn't exist yet. Only files that changed are parsed again.
- **Rebuild engine database:** parses the whole engine again, from scratch.
- **Open INDEX.md:** the project map agents start from.
- **Select engine…:** index another engine install.
- **Set up Claude Code…:** see [section 12](#12-claude-code).
- **Install skills and workflows…:** see [section 13](#13-skills-and-workflows).
- **Run evaluation…:** see [section 7](#7-the-evaluation-kit).

**Update Index** is also a command, so you can bind a key to it.

**Your repository.** Add these to `.gitignore`:

```gitignore
.llm-index/
.llm-eval/results/
```

Commit `.llm-memory/`, the shared project memory. If you use them, also commit `.llm-eval/questions.json` and the skills and workflows in `.github/skills/` and `.claude/`.

### Updating from 0.5

- **The MCP server is now called `unreal-llm-index`.** If you had selected or unselected its tools in the chat's tools picker, or allowed them, do that once more. Agent files you copied to a workspace keep working.
- **`@unreal` is deprecated.** VS Code shows a *Replace Chat Participant* warning about it. Use the **Unreal** agent, `/unreal-save` and `/unreal-memory` instead; [section 3](#unreal-deprecated) has the details.
- **New and off until you run them:** [Claude Code](#12-claude-code) and [skills and workflows](#13-skills-and-workflows).
- **The engine index** doesn't need to be rebuilt.

## 2. Connecting your model

**Copilot models** work out of the box: pick one in the chat model picker.

**Your own model**, such as a self-hosted Qwen, Llama or DeepSeek served by vLLM, SGLang, llama.cpp or LM Studio:
1. Open the chat model picker and choose to manage models.
2. Add a **Custom Endpoint** model with your server's URL. It uses the OpenAI-compatible Chat Completions API by default.
3. Turn on **tool calling**, and set the model's **context window**.
4. Select the model in chat.

VS Code's Copilot harness, where new chat sessions start, supports your own models in local sessions through `chat.agentHost.byokModels.enabled`. The setting is experimental; if your model is missing from the picker, check that it's on. Remote sessions (SSH, WSL, Dev Containers) don't support your own models yet.

**Make sure your server parses tool calls.** Without that, the model's tool calls come back as plain text and nothing happens. For Qwen 3.x on vLLM or SGLang, start the server with:

```sh
--tool-call-parser qwen3_coder --reasoning-parser qwen3
```

**Size results to your model.** Each tool result is capped at 8,000 tokens by default (`unrealLlmIndex.maxResultTokens`), and reads at 400 lines (`unrealLlmIndex.maxReadLines`):
- **Long context** (128k and up): raise the cap to 12,000–16,000 for fewer round trips.
- **Small models** (8k–32k): lower it to 2,000–4,000.
- **`0`**: evaluation runs and `@unreal` size results to whichever model is selected. Agents, which don't tell the tools their model, get the default.

To check whether a change helps your model, measure it with the [evaluation kit](#7-the-evaluation-kit).

## 3. Asking questions in chat

There are two ways in, and both use the same tools with whichever model you pick. Both work in VS Code's Copilot harness and in its Local harness, which VS Code plans to remove in February 2027.

### Agent mode

Switch chat to agent mode, and the **unreal-llm-index** tools appear in the tools picker. Ask your question normally and the model decides which tools to call.

Lookup tools are read-only, so VS Code runs them without asking. Tools that save memory notes ask first; choose **Always allow** to stop the prompts.

### The Unreal agent

Pick **Unreal** in the chat's agent list. It's agent mode with the index tools selected and instructions on how to use them: start from the project map, look things up instead of reading whole files, use references before changing code, and save decisions to memory.

To customize it, run **Unreal LLM Index: Copy Unreal Agent to Workspace**. That writes `.github/agents/unreal.agent.md`, which you can edit; the built-in agent then steps aside.

### Commands

Type these in chat:
- **`/unreal-save`** turns the conversation into memory notes. Add a few words to say what to focus on.
- **`/unreal-memory`** lists everything in project memory.

These two come with the extension. To add commands for reviews, build errors, crashes, upgrades and more, install the skills in [section 13](#13-skills-and-workflows).

### `@unreal` (deprecated)

VS Code has deprecated chat participants. They don't run in its Copilot harness, and VS Code plans to remove the Local harness, where they do run, in February 2027. Until then `@unreal` keeps working in Local chats. Use these instead:

| Instead of | Use |
|---|---|
| `@unreal <question>` | The **Unreal** agent |
| `@unreal /save` | `/unreal-save` |
| `@unreal /memory` | `/unreal-memory` |

What `@unreal` does:

- It starts every conversation from the project map and project memory.
- It calls tools on its own, showing each call as it goes and listing the code it read as clickable references. The Unreal agent shows its tool calls instead.
- In a long conversation, it remembers what earlier answers looked at, and drops old tool results before the model's context fills up.

### Questions that work well

- "How does `ACharacter::Jump` reach `UCharacterMovementComponent`?"
- "Where is `UHouseSubsystem::Generate` implemented, and what calls it?"
- "Which engine and Fab plugins does this project enable, and why?"
- "What would break if I change the signature of `FHouseLayout::AddRoom`?"
- "What did we decide about how walls are generated?", which is answered from memory.

## 4. The engine and plugins

**How the engine is found**, from the project's `EngineAssociation`:
- **A version such as `5.8`:** the Windows registry, the Epic launcher's install list (`LauncherInstalled.dat`), then the default install folder.
- **A GUID:** a registered source build, from the registry on Windows or `Install.ini` on macOS and Linux.
- **Empty:** the engine tree the project sits inside.

**Choosing it yourself:** run **Unreal LLM Index: Select Engine…**. It lists every install found, with a version for each valid one, and a Browse option. Or set `unrealLlmIndex.enginePath` to the folder that contains `Engine/`.

**What is indexed:**
- `Engine/Source/Runtime`, `Developer` and `Editor`.
- Every plugin under `Engine/Plugins`, including Fab/Marketplace plugins in `Engine/Plugins/Marketplace`.
- Platform extensions in `Engine/Platforms`.

Third-party libraries, programs, plugin templates, generated headers, and Blueprints and other assets are left out.

**Where the index lives:**
- **Location:** one SQLite database per engine install in your user cache, about 300 MB for UE 5.8:
  - `%LOCALAPPDATA%\unreal-llm-index` on Windows
  - `~/Library/Caches/unreal-llm-index` on macOS
  - `~/.cache/unreal-llm-index` on Linux
- **Changing it:** set `unrealLlmIndex.cacheDir`.
- **Shared:** every project and VS Code window using that engine uses the same database.
- **Read-only engine:** the engine folder itself is never written to.

**Keeping it current.** On startup the index is updated if it's more than 12 hours old, if the engine was updated, or if plugins were added. An update re-parses only files that changed.

With `unrealLlmIndex.engine.autoSync` set to `manual`, nothing runs on startup. An engine without a database gets a notification with an **Index now** button instead, once per session.

To do it by hand, click **LLM Index** in the status bar, or run one of these commands:
- **Update Index** updates the project and the engine database, creating the database if needed. A notification reports what changed.
- **Sync Engine Index** updates only the engine database.
- **Rebuild Engine Index** parses the whole engine again.
- **Clear Engine Index Cache** deletes the databases.

**What ranks first.** Engine results are ranked by what your project uses:
1. modules your `Build.cs` files depend on, and their public dependencies
2. plugins your project enables

A plugin is enabled if the `.uproject` enables it, if its descriptor says `EnabledByDefault`, or if an enabled plugin depends on it. `list_plugins` shows each plugin and why it's on.

**Searching engine code.** `search_code` with scope `engine` searches the modules and plugins your project uses. Pass `path_filter` with a module, plugin or folder name to search somewhere else, e.g. `"Engine"`, `"EnhancedInput"` or `"GameFramework"`. It uses the ripgrep that ships with VS Code.

## 5. Finding references and callers

**`find_references(name)`** lists where something is used:
- **calls**, including `Super::` calls and `Broadcast`/`Execute` of delegates
- **bindings**: `AddDynamic`, `BindAction(..., &AMyChar::Jump)`, `BindUFunction(this, "Jump")`, `GET_FUNCTION_NAME_CHECKED`
- **overrides** in subclasses, and the same function declared in a base class
- **uses** of types and properties

Each result names the function it's in. It covers your project and the engine code your project uses, or one scope with `scope`.

**`callers(name, depth)`** groups the call and binding sites by the calling function and can follow them up to three levels. For example, `DoJump ← CheckJumpInput ← ControlledCharacterMove ← …`.

**How it works, and its limits.** References are found by name, then sorted out with the parser and class hierarchy. There is no compiler involved, so:
- **Use qualified names** such as `ACharacter::Jump`. An ambiguous name gets a list of candidates.
- **Other classes' members are left out:** same-named members of unrelated classes are skipped, and counted at the end.
- **Uncertain calls are separated:** a call through a variable whose type isn't visible is listed under *Possibly unrelated* when the file doesn't mention the class or a subclass.
- **Comments and strings are hidden by default,** along with a function's name used without calling it. Pass `include_text: true` to see them.
- **Blueprints aren't covered:** calls from Blueprints aren't indexed, and results for Blueprint-exposed functions say so.
- **Common names:** for names that appear in many files, the files that look most like real calls are analyzed first. Narrow with `path_filter` if the result says files were skipped.

## 6. Project memory

The index describes the code. Memory keeps what the code doesn't say: why it's built this way, what you decided, what to watch out for, and what's left to do.

**What a note is.** A note is a `decision`, `fact`, `gotcha`, `task` or `summary`: one or two sentences, linked to the symbols or files it's about. Each note is a small Markdown file in `.llm-memory/`, next to your `.uproject`:

```md
---
id: k3f9a2
kind: decision
about: ["UHouseSubsystem::Generate"]
fingerprints: {"UHouseSubsystem::Generate": "9c1e04a1b7d2"}
created: 2026-09-29T10:12:00.000Z
updated: 2026-09-29T10:12:00.000Z
source: "agent"
---
Layout generation goes through UHouseSubsystem::Generate; never call FLayoutBuilder directly.
```

**How notes get saved:**
- **As the model works:** it saves notes with `remember` when you decide something together, when it learns something non-obvious, when it hits a gotcha, or when work is left unfinished.
- **`/unreal-save`:** goes back over a conversation and saves what it established, updating existing notes rather than duplicating them.
- **By hand:** you can write or edit notes yourself. A file without the header is read as a fact.

**Where notes show up:**
- **At the start of every session:** `get_index`, and `INDEX.md` for file-reading agents, list the open tasks and latest decisions.
- **Next to the code:** `read_symbol` and `get_file_outline` show notes about the code being read, including notes about a class's members when reading the class.
- **In search:** `find_symbol` marks symbols that have notes, and `recall` searches all notes by words, by the code they're about, or by kind.

**Filling and checking memory.** Two of the skills you can [install](#13-skills-and-workflows) help here. `/unreal-onboard` reads the project and proposes its first notes. `/unreal-memory-check` goes through all notes after a refactoring or an upgrade.

**Notes that may be outdated.** Each note remembers what its code looked like when it was written; whitespace doesn't count. When that code changes, the note is marked *may be outdated*. When the code is deleted, the note says so. The model then checks the code and does one of three things:
- confirms the note with `update_note(id)`
- corrects it
- deletes it with `forget`

**Sharing with your team.** Commit `.llm-memory/`. Every note is its own file, so teammates adding notes never get merge conflicts.

To turn memory off, set `unrealLlmIndex.memory.enabled` to `false`.

## 7. The evaluation kit

The evaluation kit tells you how well your model answers questions about your project. Use it to:
- choose between models
- tune `maxResultTokens`
- check that a new version of the extension helps rather than hurts

### Writing questions

Run **Unreal LLM Index: Create Evaluation Questions**. It writes `.llm-eval/questions.json` with starter questions generated from your project, covering implementations, modules, engine base classes, callers and open tasks, plus one example to copy. Then replace the generated questions with real ones from your work, questions whose answers you know:

```json
{
  "questions": [
    {
      "id": "jump-flow",
      "question": "How does ACharacter::Jump reach UCharacterMovementComponent?",
      "expect": {
        "mentions": ["CheckJumpInput", "DoJump"],
        "notMentions": ["UPawnMovementComponent"],
        "tools": ["read_symbol"],
        "maxToolCalls": 15
      },
      "reference": "Jump sets bPressedJump; CheckJumpInput calls DoJump on the movement component.",
      "note": "Why this question matters, for people reading the file."
    }
  ]
}
```

| Field | Checks |
|---|---|
| `expect.mentions` | Each word or name appears in the answer (case-insensitive). |
| `expect.notMentions` | None of these appear: useful for a wrong class the model tends to name. |
| `expect.tools` | Each tool was called at least once. |
| `expect.maxToolCalls` | The model stayed within this many tool calls. |
| `reference` | Optional. With grading on, the model scores the answer against it from 1 to 5. |

### Running it in VS Code

Run **Unreal LLM Index: Run Evaluation**:
1. Pick a model. Any chat model set up in VS Code works, including your Custom Endpoint model, so you don't need to share any endpoint details.
2. If questions have references, choose whether to grade them.

Each question is answered by the model with the index tools, starting from the project map. Memory is read but never written during a run. The report opens when it's done.

### Running it from the command line

To test against an OpenAI-compatible endpoint directly, for example in a script:

```sh
node dist/cli.js eval run MyGame/.llm-eval/questions.json --base-url http://my-server:8000/v1 --model qwen3.6 --grade --label "8k results"
```

This goes through the MCP server, and reports real token counts from the server.

### Reading the results

Reports are saved as Markdown and JSON in `.llm-eval/results/`. Each report shows the pass rate, average tool calls, time, largest prompt and grade. For each question it lists:
- every check, pass or fail
- the tool calls in order
- the full answer

To compare two runs, run **Compare Evaluation Results** in VS Code or `eval compare a.json b.json` on the command line. You get a table of both runs, question by question.

**Tips:**
- Ten to twenty questions from your real work say more than a hundred generated ones.
- Keep the question file fixed and change one thing at a time: the model, `maxResultTokens`, or the extension version.
- Token counts in VS Code runs are estimates, because the chat API doesn't report them. Command-line runs report the server's counts.

## 8. Tools reference

Paths can be any unique suffix, such as `Character.h` or `GameFramework/Character.h`. Engine paths start with `Engine/`. `scope` is `"project"`, `"engine"` or `"all"`.

| Tool | What it does |
|---|---|
| `get_index()` | The project map: modules and dependencies, each file's types, the engine and plugins in use, and memory's open tasks and latest decisions. |
| `get_module_outline(module, filter?)` | A module's or plugin's classes with their functions and properties. Large engine modules list folders first; pass `filter` (e.g. `"GameFramework"`). |
| `get_file_outline(path, type?)` | Every declaration in a file, with line numbers and links to implementations. `type` narrows it to one class; very long files get a compact outline. |
| `find_symbol(query, kind?, scope?, limit?)` | Find classes, functions, properties, enums or delegates by full or partial name. |
| `read_symbol(name, scope?)` | A function's declaration and body, or a type's declaration. Shows `UE_DEPRECATED` if it's deprecated. A class too long for one read returns its member outline. |
| `read_lines(path, start, end?)` | An exact line range of a project or engine file. |
| `search_code(pattern, scope?, path_filter?, ignore_case?, max_results?)` | Regex search of the project, or of the engine code the project uses. |
| `list_plugins(query?, include_disabled?)` | Project, engine and Fab plugins: whether each is enabled and why, plus its description and modules. |
| `find_references(name, scope?, path_filter?, include_text?, limit?)` | Where something is used: calls, bindings, overrides and uses, each with the function it's in. |
| `callers(name, depth?, scope?, path_filter?)` | Which functions call or bind a function, up to 3 levels. |
| `remember(text, kind?, about?)` | Save a memory note (asks for confirmation in agent mode). |
| `recall(query?, about?, kind?, include_done?, limit?)` | Search memory, with outdated notes flagged. |
| `update_note(id, text?, kind?, about?, status?)` | Change a note or mark a task done; with only the id, confirm an outdated note. |
| `forget(id)` | Delete a note. |

## 9. Files the extension creates

| Where | What | Commit it? |
|---|---|---|
| `<project>/.llm-index/` | The project map for agents that read files: `INDEX.md`, per-module and per-file outlines, and `symbols.json`. Regenerated automatically. | No |
| `<project>/.llm-memory/` | Project memory notes, plus a `README.md` explaining the folder. | Yes |
| `<project>/.llm-eval/questions.json` | Your evaluation questions. | Yes |
| `<project>/.llm-eval/results/` | Evaluation reports. | Your choice |
| `.github/agents/unreal.agent.md` | Only if you run **Copy Unreal Agent to Workspace**. | Yes, if you customize it |
| `.github/skills/unreal-*/`, `.claude/skills/unreal-*/`, `.claude/workflows/unreal-*.js` | Only if you run **Install Skills and Workflows**. | Yes |
| `AGENTS.md` | Only if you run **Add Instructions to AGENTS.md**; changes a marked section only. | Yes |
| VS Code's storage for the extension | Only if you run **Set Up Claude Code**: a launcher script for Claude Code. | Not in a repo |
| User cache | Engine indexes (see [section 4](#4-the-engine-and-plugins)). | Not in a repo |

## 10. Settings and commands

### Settings

| Setting | Default | What it does |
|---|---|---|
| `unrealLlmIndex.engine.enabled` | `true` | Index the engine and its plugins. |
| `unrealLlmIndex.engine.autoSync` | `onStartup` | `manual`: only update the engine database when you ask, with **Update Index** or **Index now**. |
| `unrealLlmIndex.enginePath` | | The engine folder, instead of the project's `EngineAssociation`. |
| `unrealLlmIndex.cacheDir` | user cache | Where engine indexes are kept. |
| `unrealLlmIndex.memory.enabled` | `true` | Keep project memory in `.llm-memory/`. |
| `unrealLlmIndex.maxResultTokens` | `8000` | Largest tool result; `0` sizes them to the model in evaluation runs and `@unreal`. |
| `unrealLlmIndex.maxReadLines` | `400` | Most lines per read. |
| `unrealLlmIndex.chat.maxToolRounds` | `15` | Most rounds of tool calls for one question, in evaluation runs and `@unreal`. |
| `unrealLlmIndex.registerMcpServer` | `true` | Offer the tools to VS Code chat. |
| `unrealLlmIndex.writeIndexFiles` | `true` | Keep `.llm-index/` up to date. |

### Commands

All commands are in the Command Palette under **Unreal LLM Index**.

| Command | What it does |
|---|---|
| **Update Index** | Parse the project again, and update or create the engine database. |
| **Show Actions** | The status bar menu. |
| **Open INDEX.md** / **Rebuild Index** | Open or rebuild the project map. |
| **Sync Engine Index** / **Rebuild Engine Index** | Update the engine index, or parse the whole engine again. |
| **Select Engine…** | Choose which engine install to index. |
| **Clear Engine Index Cache** | Delete engine indexes; they're rebuilt when needed. |
| **Run Evaluation** / **Create Evaluation Questions** / **Compare Evaluation Results** | The evaluation kit. |
| **Copy Unreal Agent to Workspace** | Write an editable copy of the Unreal agent. |
| **Set Up Claude Code** | Give Claude Code the index and project memory (see [section 12](#12-claude-code)). |
| **Install Skills and Workflows** | Add or update ready-made tasks for your agent (see [section 13](#13-skills-and-workflows)). |
| **Add Instructions to AGENTS.md** | Point `AGENTS.md`-reading agents at the index and memory. |

## 11. Command line

Everything also works outside VS Code with Node.js 22.13 or later. The script is `dist/cli.js`, which is in the extension's install folder or built with `npm run build`.

```sh
node dist/cli.js build   <project>                    # write .llm-index/
node dist/cli.js serve   <project>                    # MCP server on stdio, for Continue, Cline, Roo Code and others
node dist/cli.js engine  sync <project>               # build or update the engine index
node dist/cli.js engine  locate <project>             # which engine the project uses
node dist/cli.js engine  list                         # engine installs on this machine, and problems with them
node dist/cli.js tool    callers '{"name":"ACharacter::Jump","depth":2}' --project <project>
node dist/cli.js eval    init <project>               # starter evaluation questions
node dist/cli.js eval    run <questions.json> --base-url <url>/v1 --model <name> [--grade]
node dist/cli.js eval    compare <a.json> <b.json>
node dist/cli.js skills  list
node dist/cli.js skills  install [name…] [--dir <folder>] [--target copilot,claude] [--force]
```

**Options:**
- `--engine <dir>` picks the engine; `--no-engine` works with the project only.
- `--cache-dir <dir>` moves the engine cache.
- `--memory-dir <dir>` moves memory; `--no-memory` turns it off.
- `--rg <path>` sets which ripgrep to use. Otherwise it's `$UE_LLM_INDEX_RG`, the one in the VS Code folder named by `$UE_LLM_INDEX_APP_ROOT`, or `rg` on the `PATH`. Searching the whole engine needs one.
- `--max-result-tokens <n>` and `--max-read-lines <n>` set the size limits.
- `--read-only-memory` makes `serve` leave out the tools that change memory.
- `skills install` takes `--dir <folder>` (the folder you open in VS Code or start Claude Code in), `--target copilot`, `claude` or both, and `--force` to replace files you edited. Without names it installs everything.

`--help` lists everything.

A typical MCP client configuration:

```json
{
  "mcpServers": {
    "unreal-llm-index": { "command": "node", "args": ["<path>/dist/cli.js", "serve", "<path>/MyGame"] }
  }
}
```

## 12. Claude Code

Claude Code doesn't see MCP servers that VS Code extensions provide, so register the index with it once per project:

1. Run **Unreal LLM Index: Set Up Claude Code**, or choose **Set up Claude Code…** in the status bar menu.
2. Start a new Claude Code session in the project's workspace folder, in the terminal or in the Claude Code extension.

The command runs `claude mcp add` with local scope, so the server is yours alone and nothing is written into the project. If it can't find Claude Code, it offers the command to copy.

- **The tools** are the same as in VS Code, and so are the engine index and the notes in `.llm-memory/`.
- **Commands:** `/mcp__unreal-llm-index__save` saves the conversation to memory, and `/mcp__unreal-llm-index__memory` lists it.
- **Permissions:** Claude Code asks before using the tools. To allow all of them, add `mcp__unreal-llm-index` to the allow list in `/permissions`. That includes the tools that change memory notes.
- **Updates:** extension and VS Code updates don't break it. Claude Code starts a launcher script that finds the installed extension.
- **Settings:** run the command again after changing the engine path, cache folder, memory or size limits.
- **Remote hosts:** on SSH, WSL and Dev Containers, the host needs Node.js 22.13 or later on its `PATH`.

- **Several projects in one workspace:** the first is `unreal-llm-index`, the others have their project's name added, such as `unreal-llm-index-othergame`.

**Without VS Code,** register the command line yourself, in the project's folder:

```sh
claude mcp add --scope local unreal-llm-index -- node <path>/dist/cli.js serve <project>
```

**To remove it,** run `claude mcp remove unreal-llm-index` in that folder.

Next, install the [skills and workflows](#13-skills-and-workflows), so that Claude Code uses the index without being told to.

## 13. Skills and workflows

A skill is a written procedure that an agent follows for one kind of task. These use the index and project memory, so the agent looks things up instead of guessing. They're plain files in your project that you can read, edit and commit.

### Installing them

Run **Unreal LLM Index: Install Skills and Workflows**, or choose **Install skills and workflows…** in the status bar menu. Pick the agents you use and what to install. Without VS Code, use `skills install` from the [command line](#11-command-line) in the folder you open in your editor or start Claude Code in.

| Agent | Skills | Workflows |
|---|---|---|
| VS Code chat | `.github/skills/` | |
| Claude Code | `.claude/skills/` | `.claude/workflows/` |

Codex reads `.github/skills/` as well. Skills appear in new chats; in Claude Code, start a new session. Anyone on the team who uses them needs the index too, from the extension or the command line.

**Updating them.** Run the command again after updating the extension. The list shows which ones are installed, edited or have an update. Files you haven't changed are updated, and it asks before replacing ones you have. It tells them apart by the last line of each file, which holds a hash of the text, so leave that line in place.

**Changing them.** Edit the files as you like, for example to add your team's naming rules to `unreal-implement` or your own checks to `unreal-review`.

**Removing them.** Delete the skill's folder or the workflow's file.

### Skills

Type `/` and the name, with a few words about the task, or just describe the task; agents choose a skill from its description.

| Skill | Use it to |
|---|---|
| `/unreal-impact` | Find out what breaks before you rename, remove or change something, including Blueprint use and redirects. Changes nothing. |
| `/unreal-implement` | Add a feature the way the project already does things, with every engine API checked against your engine version. |
| `/unreal-review` | Review a change for what the compiler doesn't catch: garbage collection, `Super` calls, `UFUNCTION`, replication, modules, and callers that weren't updated. |
| `/unreal-build-fix` | Fix compiler, linker, Unreal Header Tool and module errors from a build log. |
| `/unreal-crash` | Find the cause of a crash, assertion or hang from a callstack. |
| `/unreal-upgrade` | List what moving to another engine version breaks or deprecates. Index the target engine first with **Select Engine…**. |
| `/unreal-onboard` | Explain how the project is built, and propose notes for project memory. |
| `/unreal-memory-check` | Check memory notes against the current code. Asks before it deletes any. |

Some examples:

```text
/unreal-impact rename UInventoryComponent::AddItem to Give and return void
/unreal-implement a component that regenerates health, replicated
/unreal-review
/unreal-build-fix <paste the errors>
/unreal-crash <paste the callstack>
/unreal-upgrade 5.8
/unreal-onboard the combat system
/unreal-memory-check
```

Skills guide the model; they don't force it. A report says what it couldn't check, such as Blueprints or a build, and a smaller model may skip steps. If results vary, ask it to show the checklist in the skill, or run it again.

### Workflows (Claude Code)

A Claude Code workflow is a script that runs several agents on one job. These split a large task into parts, have other agents check the results, and report what was left out.

| Workflow | What it does |
|---|---|
| `/unreal-deep-review [branch or path]` | Five reviewers, each with its own angle, then agents that try to disprove their findings. |
| `/unreal-upgrade-audit [version]` | Compares all the engine APIs the project uses with the indexed engine, and checks each break a second time. |
| `/unreal-map-project [area]` | Reads the project module by module, checks what it learned, and proposes notes for project memory. |

- **Cost:** they use many times the tokens of a skill. Reviewing a change of four files took 10 agents. Start with the skill, and use a workflow when the task is too large for one agent to read everything.
- **Starting one:** type its name or ask for it. Claude Code asks before it runs one, and `/workflows` shows its progress.
- **Limits:** they read up to 12 batches of files or 10 modules, verify findings in up to 12 files, and list what was left out.
- **Permissions:** agents run without interruptions if you allow the index's tools first (see [section 12](#12-claude-code)).
- **Availability:** workflows need a paid Claude plan. On Pro, turn them on in `/config`.

VS Code chat has no equivalent, so the skills cover the same tasks there with one agent.

## 14. Troubleshooting

**"No Unreal Engine install found for EngineAssociation 5.x".**
- **Check what's actually installed:** the registry can list engine versions that are no longer installed. The message lists what was tried.
- **Install that version,** or point to another one with **Select Engine…**.
- **See every install found** with `engine list`.

**The status bar says "engine not indexed".** The engine database doesn't exist yet, usually because `engine.autoSync` is `manual` or the first build was cancelled. Click the status bar item and choose **Update index**.

**The engine index is "being built" for a long time.** Another VS Code window may be building it; it's shared, and the second window waits for the first. The **Unreal LLM Index** output channel shows progress. A full build of UE 5.8 takes about 15 seconds on a many-core machine and longer on fewer cores.

**The model doesn't call tools, or prints tool calls as text.**
- Check that tool calling is turned on for your Custom Endpoint model.
- Check that your server parses tool calls, e.g. `--tool-call-parser qwen3_coder` for Qwen on vLLM or SGLang (see [section 2](#2-connecting-your-model)).
- Agents need a model that can call tools. `@unreal` falls back to answering from the index when a model can't.

**A skill doesn't appear when you type `/`.**
- Skills belong to the folder you open. Check that `.github/skills/` (VS Code) or `.claude/skills/` (Claude Code) is in that folder, not in a subfolder.
- Start a new chat or session.
- `/unreal-save` and `/unreal-memory` need a `.uproject` in the workspace and memory turned on.

**A skill runs but doesn't use the index.** The tools aren't connected. In VS Code, check that **unreal-llm-index** is selected in the tools picker, or use the **Unreal** agent. In Claude Code, run `/mcp`: the server should be connected. If it isn't listed, run **Set Up Claude Code** and start a new session in the project's workspace folder.

**Claude Code doesn't list the workflows.** They need a paid Claude plan and a recent version of Claude Code. On Pro, turn them on in `/config`.

**"Searching … engine files needs ripgrep".** Pass a module or folder as `path_filter`, install [ripgrep](https://github.com/BurntSushi/ripgrep), or set `$UE_LLM_INDEX_RG`. This only happens outside VS Code; **Set Up Claude Code** takes care of it.

**VS Code warns "Replace Chat Participant".** The warning is about `@unreal`; see [section 3](#unreal-deprecated).

**VS Code asks for confirmation on every tool call.** That should only happen for the memory tools (`remember`, `update_note`, `forget`). Choose **Always allow**. If lookup tools ask too, make sure you're on the latest version of the extension.

**Answers are cut short, or results say "[truncated …]".** Raise `unrealLlmIndex.maxResultTokens`, or ask for narrower results: pass `type` to `get_file_outline`, or `filter` to `get_module_outline`.

**A note says "may be outdated".** The code it's about changed. Ask the model to check the note, or confirm it yourself by calling `update_note` with its id.

**Folders with sample `.uproject` files get indexed**, for example test fixtures in a tools repository. The extension indexes every `.uproject` in the workspace except those under `Engine`, `Templates`, `Samples`, `Plugins`, `Intermediate`, `Binaries` and `Saved`. Open the project folder you work on rather than a parent folder.

**Using Epic's Unreal MCP as well.** UE 5.8's experimental **Unreal MCP** plugin covers the running editor: Blueprints, actors, assets and live coding. Unreal LLM Index covers C++ source and works without the editor. You can enable both in chat.
