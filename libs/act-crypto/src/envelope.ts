/**
 * Authenticated encryption with a versioned wire format. The operator's
 * key encrypts the values, one for all of them or one per group of streams:
 * there are no per-record data keys.
 *
 * Sits between the act framework's port adapters (`act-pg`, `act-sqlite`,
 * future adapters) and an operator-controlled key provider. The framework
 * itself stays unaware of encryption — this package is a leaf-level
 * helper that adapters call from their commit and query paths when an
 * operator opts in via the adapter's `pii_encryption` constructor option.
 *
 * The PII column on `events` is the first caller, but nothing here is
 * PII-specific. Any adapter holding a JSON-serializable column value
 * that wants column-level encryption with operator-controlled keys can
 * use the same primitives.
 *
 * Wire format (base64-encoded on disk):
 *
 *     [version: 1B][iv: 12B][tag: 16B][ciphertext: NB]
 *
 * - `version = 0x01` — AES-256-GCM. The version byte is the only marker
 *   `decrypt` inspects to decide how to unpack; a future algorithm bumps
 *   the byte and gains a new switch arm.
 * - `iv` — 12 random bytes per encryption. GCM's IV-uniqueness contract;
 *   `randomBytes(12)` is collision-safe at any reasonable scale.
 * - `tag` — 16-byte GCM auth tag. `decipher.final()` throws on mismatch,
 *   which `decrypt` surfaces as `DecryptionError`.
 *
 * @packageDocumentation
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Supported algorithm names. Singleton today; widen when a v2 lands.
 * The literal type keeps misspellings out of operator config at
 * compile time.
 */
export type Algorithm = "aes-256-gcm";

/** One key for every value. */
export type SingleKeyEncryption = {
  /**
   * Returns the symmetric key used for both encrypt and decrypt.
   * `makeKeyResolver` calls this once on first use and caches the
   * result for the resolver's lifetime. A new key can't read what an
   * older one wrote: re-encrypt the stored values before restarting with
   * it. Must return a 32-byte Buffer (256 bits) for AES-256-GCM.
   */
  readonly keyProvider: () => Buffer | Promise<Buffer>;
  /** Cipher selection. Locked to `aes-256-gcm` for now. */
  readonly algorithm: Algorithm;
  readonly keyId?: undefined;
};

/**
 * A key per group of streams, such as one per customer. Deleting a key from
 * the provider erases what it encrypted everywhere, backups included.
 */
export type KeyedEncryption = {
  /**
   * The id of the key that encrypts a stream's values. The same stream must
   * always give the same id.
   */
  readonly keyId: (stream: string) => string;
  /**
   * The 32-byte key with this id, or `undefined` once it is deleted. A read
   * then finds the values erased, and a write is refused. Throw when the key
   * can't be fetched: `undefined` would report live data as erased.
   */
  readonly keyProvider: (
    id: string
  ) => Buffer | undefined | Promise<Buffer | undefined>;
  /**
   * How long a key is used before the provider is asked again, and so how
   * long a deleted key can still be used. Default
   * {@link DEFAULT_KEY_TTL_MS}; 0 asks every time.
   */
  readonly keyTtlMs?: number;
  /** Cipher selection. Locked to `aes-256-gcm` for now. */
  readonly algorithm: Algorithm;
};

/**
 * Operator-supplied configuration for column encryption. Adapters
 * accept a value of this shape under whatever option name fits their
 * surface (e.g. `pii_encryption` on `PostgresStore`).
 */
export type Encryption = SingleKeyEncryption | KeyedEncryption;

/** {@link KeyedEncryption.keyTtlMs} when unset: one minute. */
export const DEFAULT_KEY_TTL_MS = 60_000;

// Most keys a keyring holds; the one unused for longest goes first.
const MAX_KEYS = 1000;

// How long "no such key" is believed, at most. Short, so a key created a
// moment after it was first asked for is found.
const MISSING_KEY_TTL_MS = 1000;

const V1_AES_256_GCM = 0x01;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;
const HEADER_LEN = 1 + IV_LEN + TAG_LEN; // 29

/**
 * Thrown when `decrypt` can't recover a payload. The message is
 * intentionally generic — the cause (corrupt framing, wrong key,
 * tampered ciphertext) is private so adversarial callers can't probe
 * for which failure mode a given input hit.
 */
export class DecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecryptionError";
  }
}

const check_key = (key: unknown): Buffer => {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LEN)
    throw new Error(
      `act-crypto: keyProvider must return a ${KEY_LEN}-byte Buffer (AES-256 requires a 256-bit key)`
    );
  return key;
};

/**
 * Wrap an {@link Encryption} config with one key into a memoized key resolver.
 *
 * The returned function calls `encryption.keyProvider` **once**, validates
 * the result is a 32-byte Buffer, and caches it for the resolver's lifetime.
 * Every later call hits the cache without re-invoking the provider —
 * important when the provider is a KMS round-trip.
 *
 * "Once" includes concurrent callers. The in-flight promise is what is
 * memoized, not the resolved key: caching the key alone would leave an
 * `await` between the cache miss and the cache write, so every caller
 * arriving before the first provider call settled would miss too and make
 * its own. On a cold process serving concurrent requests that is one KMS
 * round-trip per request instead of one per process — rate limits, per-call
 * billing, and an audit-log entry each, exactly where the memo should help.
 *
 * A rejected attempt is not cached. The next call retries, so a transient
 * KMS failure at startup does not poison the resolver for the life of the
 * adapter.
 *
 * Operators who need key rotation construct a new adapter (which makes
 * a new resolver) rather than mutating the in-flight one. The
 * resolver's lifecycle matches the adapter's, not the application's.
 *
 * @throws Error if `keyProvider` returns anything other than a
 *   32-byte Buffer, or when `keyId` is set.
 */
export function makeKeyResolver(encryption: Encryption): () => Promise<Buffer> {
  if (encryption.keyId !== undefined)
    throw new Error("act-crypto: with keyId, use makeKeyring");
  let pending: Promise<Buffer> | undefined;
  return () => {
    if (!pending) {
      pending = (async () => {
        return check_key(await encryption.keyProvider());
      })();
      // Drop a failed attempt so the next caller retries rather than
      // re-awaiting a permanently rejected promise.
      pending = pending.catch((error) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}

/**
 * Wrap an {@link Encryption} config into the lookup an adapter uses: a
 * stream's name in, its key out.
 *
 * Without `keyId` it is {@link makeKeyResolver}: one key, asked for once.
 * With it, each key is asked for once per `keyTtlMs`, also by concurrent
 * callers, and the {@link MAX_KEYS} used last are kept.
 *
 * `undefined` means the key was deleted: a read returns `null` for the
 * value, and a write must be refused. A provider that throws rejects, and
 * the next call asks again.
 *
 * @throws Error when `keyId` isn't a function, or `keyTtlMs` isn't a finite
 *   number of at least 0
 */
export function makeKeyring(
  encryption: Encryption
): (stream: string) => Promise<Buffer | undefined> {
  if (encryption.keyId === undefined) return makeKeyResolver(encryption);
  const { keyId, keyProvider, keyTtlMs = DEFAULT_KEY_TTL_MS } = encryption;
  if (typeof keyId !== "function")
    throw new Error("act-crypto: keyId must be a function of the stream name");
  if (!Number.isFinite(keyTtlMs) || keyTtlMs < 0)
    throw new Error(
      "act-crypto: keyTtlMs must be a finite number of at least 0"
    );

  type Entry = { key: Promise<Buffer | undefined>; expires: number };
  const entries = new Map<string, Entry>();
  return async (stream) => {
    const id = keyId(stream);
    if (typeof id !== "string" || !id)
      throw new Error(`act-crypto: keyId gave no key id for "${stream}"`);
    const found = entries.get(id);
    // Deleted and set again, so the map stays in order of use.
    entries.delete(id);
    if (found && Date.now() < found.expires) {
      entries.set(id, found);
      return found.key;
    }
    const ask = async () => {
      const key = await keyProvider(id);
      return key === undefined ? undefined : check_key(key);
    };
    const entry: Entry = { expires: Date.now() + keyTtlMs, key: ask() };
    entry.key.then(
      (key) => {
        if (key === undefined)
          entry.expires = Math.min(
            entry.expires,
            Date.now() + MISSING_KEY_TTL_MS
          );
      },
      // A newer answer may have taken its place meanwhile.
      () => {
        if (entries.get(id) === entry) entries.delete(id);
      }
    );
    entries.set(id, entry);
    if (entries.size > MAX_KEYS)
      entries.delete(entries.keys().next().value as string);
    return entry.key;
  };
}

/**
 * Encrypt a JSON-serializable value into a base64-framed string.
 *
 * The payload is `JSON.stringify`-ed before encryption — callers
 * holding raw bytes wrap them in a JSON-safe form (base64 string,
 * tagged object) before calling.
 *
 * @param payload Anything `JSON.stringify` can serialize. Callers
 *   filter `null`/`undefined` upstream when the storage layer treats
 *   absence specially.
 * @param resolve_key Key resolver from {@link makeKeyResolver}.
 * @returns Base64-encoded framed ciphertext suitable for a text or
 *   jsonb column.
 * @throws Error if `payload` is not JSON-serializable (`undefined`, a
 *   function, or a `Symbol` — anything `JSON.stringify` maps to
 *   `undefined`).
 */
export async function encrypt(
  payload: unknown,
  resolve_key: () => Promise<Buffer>
): Promise<string> {
  const key = await resolve_key();
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  // JSON.stringify(undefined) and JSON.stringify(fn) both return undefined;
  // Buffer.from(undefined) would throw a raw internal TypeError. Guard here
  // so callers get a clear, validated failure instead.
  const json = JSON.stringify(payload);
  if (json === undefined)
    throw new Error("act-crypto: payload is not JSON-serializable");
  const plaintext = Buffer.from(json, "utf8");
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([V1_AES_256_GCM]), iv, tag, ct]).toString(
    "base64"
  );
}

/**
 * Decrypt a base64-framed string back into the original JS value.
 *
 * @param encoded Output of a prior {@link encrypt} call.
 * @param resolve_key Key resolver from {@link makeKeyResolver}.
 * @param reviver Optional `JSON.parse` reviver. Encryption is meant to be
 *   transparent, but `encrypt` serializes through `JSON.stringify` — so a
 *   `Date` arrives back as an ISO string unless the caller revives it.
 *   Adapters pass the same reviver they use for their plaintext columns,
 *   which is what keeps an encrypted value the same runtime type as an
 *   unencrypted one.
 * @returns The original payload after `JSON.parse`.
 * @throws DecryptionError on:
 *   - input too short to hold the header
 *   - unknown version byte
 *   - GCM auth-tag mismatch (wrong key or tampered ciphertext)
 *   - any decryption-stage failure
 */
export async function decrypt(
  encoded: string,
  resolve_key: () => Promise<Buffer>,
  reviver?: (key: string, value: unknown) => unknown
): Promise<unknown> {
  const key = await resolve_key();
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < HEADER_LEN + 1)
    throw new DecryptionError("ciphertext too short to be valid");
  const version = bytes[0];
  if (version !== V1_AES_256_GCM)
    throw new DecryptionError(
      `ciphertext framing version ${version} is not supported`
    );
  const iv = bytes.subarray(1, 1 + IV_LEN);
  const tag = bytes.subarray(1 + IV_LEN, HEADER_LEN);
  const ct = bytes.subarray(HEADER_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  try {
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return JSON.parse(pt.toString("utf8"), reviver);
  } catch {
    throw new DecryptionError(
      "ciphertext failed to decrypt — wrong key, tampered payload, or corrupt framing"
    );
  }
}
