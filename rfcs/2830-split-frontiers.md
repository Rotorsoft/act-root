# RFC 2830: `splitFrontiers` on `@rotorsoft/act/adapter`

- **Issue:** #2830
- **Author:** Rotorsoft
- **Created:** 2026-12-17

## Motivation

A store's `claim` picks which eligible streams to lease: most by priority then oldest watermark, a few by watermark alone so low-priority streams aren't starved, and some from the newest end. `InMemoryStore` and `SqliteStore` each carried the same 30 lines for it. Core already shares `fairSlots`, the size of the priority-blind share, but not the split that uses it, so a third-party store that reads its candidates into memory would write those lines a third time. When the fairness rule was added (#1252), every copy had to change.

## Public surface added

One function on `@rotorsoft/act/adapter`:

```ts
function splitFrontiers<
  T extends { readonly stream: string; readonly at: number; readonly priority: number },
>(
  rows: readonly T[],
  lagging: number,
  leading: number
): { readonly row: T; readonly lagging: boolean }[];
```

## Alternatives considered

- **Do nothing.** The two copies agree today. The next change to the rule has to find both, and a new store starts by copying one.
- **Return copies, `T & { lagging: boolean }`** (the ticket's shape). A copy of a class instance loses its getters, and `InMemoryStore`'s rows are class instances: the type would promise an `at` and a `priority` the value doesn't have. Returning the caller's own row can't go wrong that way.
- **A named type for the rows.** Nobody needs to write it: the function accepts any row with those three fields.
- **Use it in Postgres too.** Postgres picks in SQL, where each side stops at its limit on an index. Reading the candidates into memory would undo that.

## Stability / charter impact

Additive: one export in the adapter contracts category. `fairSlots` stays, since Postgres calls it. No port method changes and the TCK is unchanged.
