---
"olympus-ai": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A carried spec is refused where its new base derives no fact the earlier base derived (R138, #551). A spec draft's record now holds `stackFacts`: the test framework, test command and test directory the runtime derived from the base and wrote over the run-requirements part, each null where the base gave none. `create --spec-from <run id>` refuses, as `stack-moved`, a new base that derives none of a fact the earlier base derived, such as a base with no supported test framework or one that keeps its framework and has no test left, naming the field and what the earlier base derived. A draft record stored before this release, which holds no such facts, is carried only over a base that derives all three, and is otherwise refused as the new `stack-unrecorded`. The filesystem Vault refuses a draft record whose stack facts are not three derived-or-null values, whose test command names no program, or that holds them at a station other than `spec`.
