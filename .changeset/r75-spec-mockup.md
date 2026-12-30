---
"olympus-ai": minor
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/compiler": patch
"@olympus-ai/conformance": patch
---

A spec for a UI change carries a mockup (R75, #191). `create --draft-mockup`, beside `--draft-spec` (`artifacts.mockup: 'draft'` over HTTP), asks the spec drafter for a fifth file, `mockup.json`: a closed-shape wireframe of up to four screens, each element a kind, a change (`existing`, `new`, `changed`, `removed`), a box and a short label. The runtime reads it like the other spec parts, refusing a missing, oversized or malformed one by field, and a run that asks for a mockup holds the spec exit for a person at every level (`MOCKUP_ESCALATION`). `olympus-ai draft <run> spec --mockup <new file>` writes the picture the runtime drew from the part (`GET /runs/:id/draft` returns it as `mockup`): an SVG from a closed set of elements whose text is escaped as `draft` prints text, captioned with the run, the attempt and the part's SHA-256, written only to a file that does not exist. Once the spec is approved the mockup is locked with it, its tampering refuses the run like the spec's, and it is granted at `build` alone through the new `mockup` context grant; the table check refuses it anywhere else. A run that does not ask writes no mockup, and its record reads as before. Six registry entries hold each of these.
