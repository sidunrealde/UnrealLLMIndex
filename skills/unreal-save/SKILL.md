---
name: unreal-save
description: Save this conversation's decisions, facts, gotchas and open tasks to the Unreal project's memory.
argument-hint: What to focus on (optional)
disable-model-invocation: true
---
# Save to project memory

Use the unreal-llm-index tools.

Save what this conversation established to project memory, so later sessions start from it. First call recall to see what is already saved. Then, for each decision made, non-obvious fact learned about the code, gotcha found, or task left unfinished, call remember with one self-contained note of one or two sentences, attached to the symbols or files it is about. Update notes that changed with update_note instead of adding duplicates, and mark finished tasks done. Skip anything obvious from the code itself. Finish with one line saying what you saved.

If the user added anything to the command, take it into account.
