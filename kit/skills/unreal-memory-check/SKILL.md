---
name: unreal-memory-check
description: Check Unreal project memory against the current code, then confirm, correct or remove notes. Use after a refactoring, merge or engine upgrade, when notes are marked as possibly outdated, when memory contains duplicates or finished tasks, or when a note turns out to be wrong.
argument-hint: A class or area (optional, default is all notes)
---
# Check project memory

Notes are trusted by every later session, so a wrong one does more harm than a missing one. Change a note only after reading the code it's about.

1. Call `recall` with `include_done` true and limit 50. If the user named an area, use `about`. If more notes exist than were returned, go through them by `kind`.
2. For each note marked as possibly outdated or whose code is gone, read the code with `read_symbol` or `find_symbol`:
   - **Still true:** `update_note` with only the id, which records the current code as checked.
   - **True, but described differently now:** `update_note` with new text, and `about` if the symbol was renamed.
   - **No longer true:** propose `forget`, and say what changed.
   - **Can't tell from the code**, such as a decision about design: leave it and ask.
3. For tasks, check whether the code shows the work is done. Then use `update_note` with status `done`.
4. Look for notes that say the same thing or contradict each other. For duplicates, keep the more specific one. For a contradiction, the code decides when it can; otherwise ask.

Confirm and correct notes as you go, but list the notes you want to delete and wait for agreement, because `forget` can't be undone here.

Finish with counts: confirmed, corrected, done, proposed for deletion, left for the user.
