---
"@olympus-ai/sandbox": minor
---

R77: every container and network a local provider creates carries an
ownership label, `factory-sandbox.owner`, whether or not its caller passed
`labels`, and a caller that names that key is refused. `sweepLeftovers`
removes labelled containers that have been exited, dead, or created and never
started for thirty minutes, then labelled networks no container is on. It
never forces a removal, so the daemon keeps a container that is running, and
it finds nothing by name (#260). A waiter on an image tag's lock now waits on
a holder file that is empty or part written instead of failing on the parse
(#253).
