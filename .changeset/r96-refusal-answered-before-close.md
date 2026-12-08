---
"@olympus-ai/api": patch
---

A delivery refused before its body is read is now answered before its connection closes. The server reads the rest of a refused body and throws it away, up to `REFUSED_DRAIN_BYTES` (four times the delivery cap) and `REFUSED_DRAIN_MS` (10 s), and keeps the connection open. Before, it closed the connection as the last byte arrived, and a sender could lose the 413 (#366). A chunked body refused part-way through no longer has its connection cut either. Past either bound, or when the declared length already passes it, the server ends its side only once the answer is written. It then reads on for up to `REFUSED_LINGER_MS` (2 s), destroys the socket, and dispatches nothing more sent on that connection.
