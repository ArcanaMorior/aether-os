# Releasing

A tag is a promise. Whoever reads it should be able to assume three things: the
changelog explains what changed, the gate was green when it was cut, and the demo
they can open runs that version.

Those three things were not true on 7 December 2026. Four tags were published in
one evening (`v0.3.0` … `v0.3.3`), two of them for documentation and CI changes;
one release went out with the demo still on the previous build; and the README
went on advertising "7 languages" after हिन्दी had shipped. Nothing was broken
and nothing was lost — the tags simply did not mean anything.

## The rule

- **`main` is continuous work.** Push to it as often as you like.
- **A tag means a release.** It needs all three of these, or it is not a tag:
  1. an entry in `CHANGELOG.md` with the date;
  2. `npm run verify`, `npm run i18n:audit` and `npm run publish:check` green —
     plus the e2e suite on all three engines for anything the interface touches;
  3. the demo deployed from that commit and reachable.
- **Tooling, tests and documentation ride along.** They get no tag of their own;
  they are published with the next release. A version number is a promise about
  the software, not about the repository's plumbing.
- **Never move or delete a published tag.** If a release is wrong, cut the next
  one. Tags are history, including the inconvenient parts.

## One command

```bash
node scripts/release.mjs 0.4.0 --dry-run   # check everything, change nothing
node scripts/release.mjs 0.4.0 --full      # the same, plus e2e on three engines
```

It refuses a dirty tree, a version that is not greater than the last tag, and a
missing changelog entry; runs the gate; tags with the project identity; pushes to
every remote and checks that they agree; deploys the demo and verifies it answers.

## Why not CI

The gate is local because it is the same command a contributor runs. CI can fail
for reasons that have nothing to do with the software — on this project it fails
on WebKit in the GitHub runner and not on the developer's machine — and a release
that waits for a machine you do not control is a release that ships late or gets
bypassed. CI is an early warning; the release command is the gate.
