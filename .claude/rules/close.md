---
paths:
  - "**/close*.ts"
  - "**/autoclose*.ts"
  - "recipes/close*/**"
  - "docs/docs/guides/close-policies.md"
---

# Close the books

- **Windowed close prunes, it does not retire:** it deletes only below the closest safe snapshot; `keep` needs `.snap(...)` and is in days, never ms, seconds or minutes. [close-policies](../../docs/docs/guides/close-policies.md)
- **`.autocloses({ is: "Foo" })` throws at build once `Foo_v2` exists:** name both versions there while old streams close. [event-schema-evolution](../../docs/docs/architecture/event-schema-evolution.md#the-versioning-convention-is-the-deprecation-signal-act-403)
