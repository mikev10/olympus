---
"@olympus-ai/api": minor
"@olympus-ai/conformance": minor
---

R90: the example run grants planning, so `create --draft-plan` is admitted on a first run with no hand edit (#256). The policy `factory-host init` writes, and `examples/policy.yaml`, gain a `planning` key bounding a drafted task graph at one build task under the role `builder`, and a scope at `plan` for the roles `planner` and `plan-critic` with no egress; `planner.md` and `plan-critic.md` are written with the other role files. `init` still writes `.factory/graph.json` and prints the `--graph` command, and adds one line saying `--draft-plan` may replace it. The second model family `init` offers, commented out, now names `planCritic` with the other critics, so a drafted plan is judged by another family when a person turns it on. A setup written by an earlier `init` is unchanged and still refuses `--draft-plan` until its policy is edited.
