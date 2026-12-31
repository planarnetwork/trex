# Changesets

Versioning goes through [changesets](https://github.com/changesets/changesets). Any change
that should reach a user needs one:

```
npm run changeset
```

Pick the bump type and commit the generated markdown file with your change. On master the
release workflow opens a "Version packages" pull request that applies every pending changeset
to the version and the changelog, and merging that pull request publishes to npm.

The package ships a dual CJS/ESM build with a `worker` subpath export, so a change to what is
exported is a breaking change even when the algorithm is untouched.
