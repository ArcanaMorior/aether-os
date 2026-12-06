# AETHER bridge

The only part of AETHER that leaves the browser tab. It runs on `127.0.0.1`, speaks
HTTP, and executes **only what you have allowed**.

```bash
# 1. allow the commands you want (literal prefixes, comma separated)
export AETHER_BRIDGE_ALLOW='git status,git log,ls,pwd,cat'

# 2. start it
node bridge/aether-bridge.mjs
#    aether-bridge 0.1.0 on http://127.0.0.1:7788
#    token: /home/you/.aether/bridge-token
```

Then paste the token into AETHER: `bridge <token>` from the intent bar, or set it
in Settings. The workspace shows `bridge: connected` and the terminal accepts
`!<command>`, which runs on your machine and prints the real output.

## The security model, plainly

| Rule | Why |
| --- | --- |
| Binds `127.0.0.1` only | It is not reachable from the network, only from your machine |
| `/exec` needs a bearer token | A random 32-byte secret in `~/.aether/bridge-token` (mode `0600`), created on first run |
| Commands must match `AETHER_BRIDGE_ALLOW` | Literal prefixes, not regexes. **Empty allowlist = nothing runs.** The default is refusal, not trust |
| One command, no chaining | `;`, `&&`, `|`, `$()`, backticks, `<`, `>` are refused: a prefix match must not smuggle a second program |
| CORS answers only `localhost`/`127.0.0.1` origins | Another site cannot drive your bridge from a tab |
| 20 s timeout, 1 MB output cap, every run logged | A runaway command cannot take the bridge with it |

What it does **not** do: it does not sandbox the command. A command you allowed
runs with your user's permissions. Allow `git` and `ls`, not `bash` and `node`.

The browser side pairs with a token stored in the workspace's own storage; it
never sends the token anywhere but this loopback port.
