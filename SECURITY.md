# Security

## Reporting a vulnerability

Please report it privately, through this repository's **Security** tab → **Report a
vulnerability** (a GitHub security advisory). Don't open a public issue or pull request for it.

Say what an attacker can do, and how: a document, a link or a paste that shows it is the most useful.
Once a fix is released, the advisory is published with credit to you, unless you would rather not be
named.

## Supported versions

The latest release on npm. Before 1.0, fixes go into a new release rather than into older ones.

## Scope

Most of all, anything that runs script or leaks data through content:

- display HTML from `@codertapsu/editor-render` that runs script, loads what it should not, or
  breaks out of its markup;
- a stored document, paste or collaborative update that gets past editor-core's validation
  (`toValidDoc`), its URL checks, or the schema;
- an embed that reaches a provider outside the allowlist, or a frame with more rights than its
  sandbox grants.
