# Changesets

Each file here describes a change for the next release: which packages it touches, how much (patch,
minor, major) and a sentence or two for the changelog. Add one with `pnpm changeset`. The three
packages share one version, so a change to any of them releases all three.

On `main`, the release workflow turns the pending changesets into a release pull request; merging
that pull request publishes the packages.

A changeset with no packages in its header releases nothing. While only such changesets are pending,
the release workflow does nothing.
