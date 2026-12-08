---
"@olympus-ai/api": patch
---

A delivery refused before its body is read is now answered before its connection closes. The server reads the rest of a refused body and throws it away, up to `REFUSED_DRAIN_BYTES` (four times the delivery cap), and keeps the connection open. Before, it closed the connection as the last byte arrived, and a sender could lose the 413 (#366). A chunked body refused part-way through no longer has its connection cut either. Past the bound, the server ends its side only once the answer is written, keeps reading for up to two seconds, and then closes.
