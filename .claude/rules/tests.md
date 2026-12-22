---
paths:
  - "**/*.spec.ts"
  - "**/*.spec.tsx"
  - "libs/act-tck/src/**"
---

# Tests

- **Run vitest from the repo root:** from a package directory a spec can pass against stale `dist/`.
- **Use `fixture(builder)`** (`sandbox` for several Acts). To walk the pipeline, build with `autoSettle: false` and call `await app.correlate(); await app.drain();`; otherwise wait for the outcome, never a fixed time. [testing](../../docs/docs/concepts/testing.md)
