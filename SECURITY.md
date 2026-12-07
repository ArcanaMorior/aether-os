# Security

Short version: this is a local workspace that runs code you install, talks to a
loopback daemon you start, and encrypts its own storage if you ask. Here is
exactly what that protects, and what it does not.

## What is enforced, and where

### 1. Capabilities: nothing starts with full power

Every installed module declares what it needs in its own header:

```json
"capabilities": { "fsRead": ["/notes/**"], "fsWrite": ["/notes/**"], "pipes": true }
```

The kernel hands the module a **filtered filesystem** and nothing else. A read or
write outside the declared patterns throws inside the module's own panel; the
workspace is untouched. `pipes` and `commands` are absent unless granted.
Omitting a capability means none, not "all".

Rules are checked the same way against `/system/capabilities.json` before they
write, and an actor with no entry is refused (`openByDefault: false`).

Tests that keep this true: `tests/module-guard.test.ts` (the guard refuses,
precisely) and `tests/e2e/modules.spec.ts` (a hostile module mounts, throws, and
writes nothing).

### 2. The bridge: binaries, not shell lines

`bridge/aether-bridge.mjs` binds `127.0.0.1` only and refuses everything by
default:

| Control | Detail |
| ------- | ------ |
| Token | 32 random bytes in `~/.aether/bridge-token`, mode `0600`, created on first run |
| Allowlist | a list of **binaries** (`git, ls, cat`); empty means nothing runs |
| No shell | `spawn(bin, args)` — arguments are an array, never a concatenated string. Chaining characters (semicolon, `&&`, pipe, `$()`) are therefore just text inside an argument |
| Argument limits | no NUL bytes, ≤ 4 KB per argument |
| Timeout | 20 s, then `SIGKILL` |
| Output | capped at 1 MB per stream |
| CORS | answers only `localhost` / `127.0.0.1` origins |
| Logging | every run and every refusal on stdout |

There is no `sh -c` in the daemon. A file name or a note title can never become a
second command, because there is no parser to fool.

### 3. A module cannot take the tab down

Modules can run in a **worker** (`"runtime": "worker"`), where they have no DOM
and no kernel: every file operation is an RPC the host checks against the same
capabilities, and a watchdog terminates a module that stops answering (spin
before mount → start timeout; spin after → missed heartbeats). The workspace
keeps running; the module gets an error panel.

`tests/e2e/isolation.spec.ts` proves it: a module with `while (true)` is killed
and the intent bar still answers.

Modules that draw their own DOM (`"runtime": "page"`) stay in the page and are
guarded by capabilities only — they can still burn CPU. That is the trade: the
page runtime exists for the built-in modules and for rich UI, not for code you
downloaded.

### 4. Automation cannot run away

- A rule never fires on the write it just made.
- Per-rule cooldown (250 ms – 60 s), chain depth 3, budget of 60 actions per
  minute across all rules.
- `whatif` replays the timeline through a rule **before** it is enabled, and
  reports how many writes and how many duplicates it would have produced.
  Nothing is written by the dry run.
- Modules run in the page: a module that throws is caught by its own panel. A
  module cannot be preempted mid-loop — see the limits below.

### 5. The relay: a room, a token, and no content

`relay/aether-relay.mjs` lets two machines share a workspace: sessions publish
their own ops (the same protocol as the two-tab path) and read peers through
Server-Sent Events. It stores nothing, merges nothing and inspects nothing.

| Control | Detail |
| --- | --- |
| Room + token | `?room=<id>&token=<secret>`; the room is the scope, the token the key |
| Origin | only `localhost` origins are answered — another site cannot join your room |
| Body cap | 2 MB per publish |
| Plaintext | the stream is not encrypted: LAN or TLS only, stated in `relay/README.md` |

### 6. Encryption at rest

Opt-in, per workspace: PBKDF2-SHA-256 (210k rounds) with a fresh salt, AES-GCM
with a fresh IV per save. The passphrase is never stored. When the payload is
encrypted, the plaintext mirror in `localStorage` is deleted, not updated.

The encryption key lives in memory for the session. If you cancel the unlock
dialog, the session starts empty and **saving stays off** — an empty workspace
never overwrites the ciphertext.

## What this does NOT protect

Say it plainly, because a security page that only lists wins is marketing:

- **A machine you do not control.** Malware with your user's permissions, a
  compromised browser, or another extension in the same profile can read the
  decrypted state while the workspace is unlocked. Nothing in a browser can fix
  that.
- **Page-runtime modules are not sandboxed from the CPU.** A module that draws
  its own DOM runs in the page: it cannot reach the kernel (it gets a filtered
  filesystem), but a loop in it hangs the tab. The worker runtime exists for
  exactly that reason, and it is the one to choose for code you did not write.
- **Capabilities are enforced at the API, not at the CPU.** A module cannot call
  `kernel.fs.write` outside its grant; it could still, in principle, use browser
  APIs directly (e.g. `fetch`) — which is why modules are installed from files
  you chose, and why the panel shows the grant before writing anything.
- **The relay trusts the token holder.** Anyone with the room and token can
  publish ops, exactly as anyone with the bridge token can run an allowed binary.
- **The bridge trusts the token holder.** Anyone who can read
  `~/.aether/bridge-token` can run any allowed binary. The token is not a
  sandbox; the allowlist is.
- **A forgotten passphrase means a lost workspace.** There is no recovery, by
  design, and the dialog says so before you set one.
- **The data leaves with a bundle.** Exported bundles are signed with a digest,
  not encrypted. If you share one, you shared the content.

## Reporting

Open an issue with the reproduction and the impact. Please do not include
personal data, tokens, or the contents of a real workspace.

## Reporting

Anything in this file that turns out to be false is a security report, and the
most valuable kind: a capability that leaks, a bundle that verifies after being
changed, a rule that writes outside its surface.

- **Sensitive:** write to `<maintainer email>` — replace this line before
  publishing, it is the only placeholder in the repository. Encrypt with the
  key published on the maintainer's Codeberg profile if you want to.
- **Not sensitive:** open an issue on Codeberg with the `security` label.

Please include the AETHER version (`Settings → About`), the browser, and the
smallest sequence that reproduces it. A failing test is the best report there
is; a failing test *and* the fix is better.
