---
name: unreal-crash
description: Find the cause of an Unreal crash, ensure, check failure, access violation or hang from a callstack or log. Use when someone pastes a callstack, a log with "Assertion failed", "EXCEPTION_ACCESS_VIOLATION", "Fatal error", "Ensure condition failed" or "LowLevelFatalError", or says the game or editor crashes.
argument-hint: The callstack or log
---
# Find the cause of a crash

The frame that crashed is rarely where the mistake is. Work back from it to the project code that broke a rule the engine relies on.

1. **Read the evidence.** Note the message, the address (near zero means a null pointer; patterns such as `0xdddddddd` or a random high address mean freed memory), the thread, and the engine version. Compare the version with `get_index`; if they differ, line numbers in engine frames are off, so match functions by name.
2. **Check known problems.** Call `recall` for the top project class and kind `gotcha`.
3. **Read the frames, top down.** Use `read_symbol` for each function until you are two frames past the first project frame, and `read_lines` around the reported line. For an assertion, use `search_code` with scope `engine` for a few words of the condition, and read the comment and code around it. It says which rule was broken.
4. **Name the rule that was broken.** Common ones:
   - An object was garbage collected: a member pointer without `UPROPERTY()`, a raw pointer captured in a lambda, timer or async task, or a delegate never unbound. Use `find_references` on the member to see every place that sets or reads it.
   - It ran too early: the constructor, a class default object, before `BeginPlay`, or a world that isn't there yet.
   - It ran too late: after `EndPlay`, during a level change, or in a callback that outlived its object.
   - It ran on the wrong thread: `UObject` access away from the game thread.
   - A container changed while being looped over, or an index was used without a check.
   - Net role: code for the server ran on a client, or a pointer hadn't replicated yet.
5. **Prove it.** Use `callers` with depth 2 or 3 to find a path that reaches the crash in that state. Look for evidence against your explanation as well. If two explanations remain, say what log line or breakpoint would tell them apart.

Report in this form:

```
Cause: one sentence, with how sure you are
Path: file:line -> file:line -> crash
Evidence: what in the callstack or code shows it
Fix: the smallest change at the cause, not a null check at the crash, unless null is a valid state there
Same mistake elsewhere: file:line, from search_code or find_references
```

Ask before changing code, unless you were asked to fix it. After a confirmed fix, save a gotcha with `remember`, attached to the function that had the mistake.
