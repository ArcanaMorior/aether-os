# Security policy

AETHER OS is a static, client-side workspace. It has no server, no accounts, no
network calls at runtime, and all state lives in the browser's `localStorage`.

## Supported versions

The latest release on `main` is supported. Older tags receive fixes only for
issues that also affect the current release.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability.

Use GitHub's private vulnerability reporting on the repository
(**Security → Report a vulnerability**). Include:

- the affected version or commit,
- a minimal reproduction (steps, or a workspace JSON if relevant),
- the impact you can prove, and
- the browser and operating system.

You can expect an initial reply within seven days. Once a fix is available we
will publish an advisory and credit the reporter unless you ask otherwise.

## Scope

In scope:

- cross-site scripting through imported workspace files, note content, file
  names or terminal input,
- data loss or workspace corruption caused by crafted imports,
- bypasses of the import validation or the persistence guards.

Out of scope:

- issues that require a compromised browser profile or a malicious extension,
- denial of service by filling your own `localStorage` (the app reports it),
- missing hardening headers on third-party static hosting that you configure
  yourself.
