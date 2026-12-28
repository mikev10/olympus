---
"olympus-ai": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A nightly reviewer's record names the image its seat ran in (R137, #218). `NightlyReview` gains `harnessImage`: the content ID of the image the seat's sandbox was started from, `no-sandbox` where the sandbox runs no image, and null where no call was made. The runtime fills it from the image it provisioned, never from anything the driver says, for a call that returned, one that failed, and one whose sandbox could not be read at teardown. A seat whose image is neither `none` nor a content ID is refused before its sandbox starts. Both Vaults refuse a nightly record whose review is not an object, names `not-recorded`, a tag, or no image, or names none beside a cost, an egress log, a claim or a finding, each of which only a call produces. A review stored before R137 is read as `not-recorded`; its bytes and its name are unchanged. Two registry entries hold this: `I2.nightly-review-names-its-harness-image` and `I5.nightly-review-image-unnamed-is-refused`.
