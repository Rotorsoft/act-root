import {
  type IdempotencyStoreUnderTest,
  runIdempotencyStoreTck,
} from "@rotorsoft/act-tck";
import { InMemoryIdempotencyStore } from "../src/idempotency/index.js";

// The records of one process, shared by every receiver in it: the only
// topology an in-process store serves.
const store = new InMemoryIdempotencyStore({ ttlMs: 60_000, maxEntries: 8 });

runIdempotencyStoreTck({
  name: "InMemoryIdempotencyStore",
  factory: () => store,
  ttlMs: 60_000,
  maxEntries: 8,
});

// The same records behind a handle per receiver, the shape of a durable
// adapter whose every client reaches one database.
const handles = new Set<IdempotencyStoreUnderTest>();
runIdempotencyStoreTck({
  name: "InMemoryIdempotencyStore (a handle per receiver)",
  factory: () => {
    const handle: IdempotencyStoreUnderTest = {
      claim: (key, now) => store.claim(key, now),
      commit: (key, now) => store.commit(key, now),
      release: (key) => store.release(key),
    };
    handles.add(handle);
    return handle;
  },
  dispose: (handle) => {
    expect(handles.delete(handle)).toBe(true);
  },
});
