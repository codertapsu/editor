---
---

Holds the release workflow until the first release. None of the packages is on npm yet, so with no changesets pending the workflow would plan a publish of the current versions (core 0.3.1, render and react 0.0.0) on every push to `main`. An empty changeset releases nothing and keeps it idle; `changeset version` deletes this file along with the first release's changesets.
