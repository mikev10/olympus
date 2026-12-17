---
"@olympus-ai/api": minor
---

`outcomes` publishes where runs spend their time, per station (R116): time in station from each entry to the next or to the run's end, waiting in station for a human approval beside it, and the unfinished runs in flight by the station each last entered. Every figure is derived from the station entries run state holds and the approval record, on the runtime's clock. R2's figures are unchanged. The nightly snapshot compares the new figures from the first night that holds them, so the night after the upgrade reports no drift for them.
