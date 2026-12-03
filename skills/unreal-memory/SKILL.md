---
name: unreal-memory
description: Show the Unreal project's memory, with the open tasks, decisions, gotchas and facts from earlier sessions.
disable-model-invocation: true
---
# Show project memory

Use the unreal-llm-index tools.

Show what is in project memory. Call recall once with include_done true and limit 50, and no other filters, then list every note it returns: open tasks first, then decisions, gotchas, facts, summaries and finished tasks. Keep each note's id, its text and what it is about, and point out notes marked possibly outdated. Don't look anything else up, and don't change any notes.
