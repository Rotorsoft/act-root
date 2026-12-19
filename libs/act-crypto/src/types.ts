/** The public types of this package. */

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
   * `DEFAULT_KEY_TTL_MS`; 0 asks every time.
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
