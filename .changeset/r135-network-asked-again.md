---
"olympus-ai": patch
"@olympus-ai/sandbox": patch
---

A sandbox network the Docker daemon refuses because the addresses it picked overlap another network's (`networks have overlapping IPv4`) is asked for again, after a one-second pause, up to three times in all (R135, #529). Every other answer from the daemon is still refused at once. After the third refusal the sandbox is refused as before, and the message says how many times the network was asked for and gives the daemon's last answer. Whatever a refused asking left under the network's name is removed before the next. The proxy's and the relay's outbound networks are now made through the same function as the internal ones, so all three follow the one rule; only an internal network is read back for the host's address, as before.
