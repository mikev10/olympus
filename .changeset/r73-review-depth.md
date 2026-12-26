---
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A policy can review a change more deeply where it touches paths marked as
risky (R73, #237). `riskClasses` names classes of paths, and a class sets
one or more of: the lowest tier the review seats run at (`reviewTier`), how
many of the panel's seats review the change (`reviewSeats`), and that a
person approves the `review` exit (`approval: human-required`).
`reviewPanel.seats` says how many seats review a change no class touches;
left out, every seat does, as before. The runtime decides which classes a
change touches from the accepted change's paths alone, records it as a
`review-classified` decision before the first review seat runs, and applies
the strictest of the touched classes. A seat not called for ends
`not-called-for`. A class that sets nothing, asks for fewer seats than the
default or names another approval is refused when the policy loads, and a
class's tier below a role's own changes nothing. `create` refuses a class
whose tier a seat's driver cannot fill, and `resume` one that would seat, at
that tier, the reviewer that already filled another seat. A policy with neither key reviews and records
exactly as before.
