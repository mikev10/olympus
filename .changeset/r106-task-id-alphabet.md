---
"@olympus-ai/api": patch
"@olympus-ai/compiler": patch
"@olympus-ai/conformance": patch
---

A task's id and role are held to a rule at admission (R106, #410). A task id is ASCII letters, digits, `.`, `_` and `-`, begins with a letter or a digit, is at most 64 characters, and is not a name native Windows keeps for a device; ids that differ only in case are the same id, and a dependency is held to the same rule. A task's role is held to the rule a role file is named by. A graph that breaks either is refused as `not-an-id` or `not-a-role-id`, and the refusal never quotes the text it refused. The rule is `parseGraph`'s, so a named graph, a drafted graph and one read again on resume are held alike, and a drafted graph that breaks it goes back to the planner, whose role text now states it.
