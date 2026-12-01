# RFC 2668: a pii-encryption TCK

- **Issue:** #2668
- **Author:** Rotorsoft
- **Created:** 2026-12-01

## Motivation

act-pg and act-sqlite both offer `pii_encryption`: AES-256-GCM envelope encryption of the `events.pii` column, done inside the adapter. Each had its own spec for it, 462 and 389 lines, and the two were the same suite with a different store factory and raw read. The copies had already drifted: act-sqlite lacked the case where a read that declines the payload (`with_pii: false`) must survive rows it cannot decrypt, the case that keeps a corrupt row from stopping every stream's reactions.

`runStoreTck`'s `pii_isolation` capability covers pii in the clear. Nothing covers the encryption around it, so a third-party adapter that offers `pii_encryption` has nothing to hold it to the same behavior as the in-tree ones.

## Public surface added

From `@rotorsoft/act-tck`:

- **`runPiiEncryptionTck(options: PiiEncryptionTckOptions): void`**: registers the suite with vitest, like the other `run*Tck` functions.
- **`PiiEncryptionTckOptions`**: `{ readonly name: string; readonly open: () => Promise<PiiEncryptionTckDb> }`. `open` runs once per test.
- **`PiiEncryptionTckDb`**: one database under test.
  - `store(key?: Buffer): Promise<PiiEncryptionStore>` opens a store on it, encrypting with `key` when given.
  - `readPii(stream): Promise<unknown[]>` reads the raw column, JSON-decoded, in version order.
  - `corruptPii(stream): Promise<void>` overwrites the column with a value that is not a valid ciphertext.
  - `close(): Promise<void>` releases what `open` acquired.
- **`PiiEncryptionStore`**: `Store & Required<Pick<Store, "forget_pii" | "restore">>`. An adapter that encrypts pii implements both optional methods, and the kit exercises them.

The cases: round-trip with only ciphertext at rest; `forget_pii` over ciphertext; events without pii; wrong key and tampered value fail with `DecryptionError`; a declining read survives corrupt rows; rows written before encryption stay readable; the restore driver encrypts; a `Date` in pii comes back as the same ISO string as one in `data`.

## Alternatives considered

- **Keep two copies.** They had drifted once already, and a third adapter would make a third.
- **A shared, unpublished file at the repo root.** Tried first in #2678. It is the only spec in the repo that imports across package folders, so both adapters' `tsconfig.json` had to widen `rootDir` to the repo root, and the contract checker had to scan a new folder. Third-party adapters couldn't use it.
- **A capability on `runStoreTck`.** The store TCK takes one factory, and the encryption cases need two stores with different keys on one database, a plaintext store beside an encrypted one, and raw reads and writes of the column. Those don't fit `StoreTckOptions` without growing it for every adapter.
- **Depend on act-crypto to check `instanceof DecryptionError`.** The kit matches the error by its `name` instead, so act-tck gains no dependency.

## Stability / charter impact

Additive: new exports from `@rotorsoft/act-tck` (adapter contracts, test kit). Nothing existing changes. No port method is added; the kit tests an adapter option, `pii_encryption`, which act-pg and act-sqlite already have.

## Open questions

None.
