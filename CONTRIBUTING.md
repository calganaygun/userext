# Contributing

Thanks for helping improve `userext`.

## Local setup

```sh
npm test
node ./bin/userext.js init /tmp/userext-demo --force
node ./bin/userext.js build --cwd /tmp/userext-demo
```

## Development notes

- Keep the CLI dependency-light unless a dependency removes substantial maintenance burden.
- Prefer deterministic build output and stable project state.
- Treat userscript metadata as source of truth whenever possible.
- Keep generated project files readable and boring.

## Pull requests

Please include:

- A short description of the behavior change.
- Tests or a smoke-test note.
- Any compatibility notes for Chrome, Firefox, or Safari.
