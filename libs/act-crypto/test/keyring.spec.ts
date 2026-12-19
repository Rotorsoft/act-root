/** Which key a stream gets, how often the provider is asked, and for how long. */
import { randomBytes } from "node:crypto";
import {
  DEFAULT_KEY_TTL_MS,
  makeKeyResolver,
  makeKeyring,
} from "../src/index.js";

const algorithm = "aes-256-gcm" as const;
const keyId = (stream: string) => stream.split(":")[0];

describe("makeKeyring", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("without keyId, gives every stream the one key, asked for once", async () => {
    const key = randomBytes(32);
    const keyProvider = vi.fn(() => key);
    const keyring = makeKeyring({ algorithm, keyProvider });
    expect(await keyring("a:1")).toBe(key);
    vi.advanceTimersByTime(DEFAULT_KEY_TTL_MS * 10);
    expect(await keyring("b:1")).toBe(key);
    expect(keyProvider).toHaveBeenCalledTimes(1);
  });

  it("asks once per key id, also for concurrent callers, until its time is up", async () => {
    const keyProvider = vi.fn(async (_id: string) => randomBytes(32));
    const keyring = makeKeyring({ algorithm, keyId, keyProvider });
    const [a1, a2, b1] = await Promise.all([
      keyring("a:1"),
      keyring("a:2"),
      keyring("b:1"),
    ]);
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b1);
    expect(keyProvider.mock.calls).toEqual([["a"], ["b"]]);
    vi.advanceTimersByTime(DEFAULT_KEY_TTL_MS - 1);
    expect(await keyring("a:3")).toBe(a1);
    vi.advanceTimersByTime(1);
    expect(await keyring("a:3")).not.toBe(a1);
    expect(keyProvider).toHaveBeenCalledTimes(3);
  });

  it("believes a missing key for a second at most", async () => {
    let key: Buffer | undefined;
    const keyProvider = vi.fn(() => key);
    const keyring = makeKeyring({ algorithm, keyId, keyProvider });
    expect(await keyring("a:1")).toBeUndefined();
    key = randomBytes(32);
    expect(await keyring("a:1")).toBeUndefined();
    expect(keyProvider).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(await keyring("a:1")).toBe(key);
  });

  it("asks again after a failure, also one that outlived its time", async () => {
    const key = randomBytes(32);
    const keyProvider = vi.fn<(id: string) => Promise<Buffer>>();
    const keyring = makeKeyring({
      algorithm,
      keyId,
      keyProvider,
      keyTtlMs: 10,
    });
    keyProvider.mockRejectedValueOnce(new Error("down"));
    await expect(keyring("a:1")).rejects.toThrow("down");
    keyProvider.mockImplementationOnce(() => {
      throw new Error("down at once");
    });
    await expect(keyring("a:1")).rejects.toThrow("down at once");

    // A slow call fails after a newer one answered: the newer key stays.
    let fail!: (error: Error) => void;
    keyProvider.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      })
    );
    const slow = keyring("a:1");
    vi.advanceTimersByTime(10);
    keyProvider.mockResolvedValue(key);
    expect(await keyring("a:1")).toBe(key);
    fail(new Error("late"));
    await expect(slow).rejects.toThrow("late");
    expect(await keyring("a:1")).toBe(key);
    expect(keyProvider).toHaveBeenCalledTimes(4);
  });

  it("keeps the thousand keys used last", async () => {
    const keyProvider = vi.fn((_id: string) => randomBytes(32));
    const keyring = makeKeyring({ algorithm, keyId, keyProvider });
    for (let i = 0; i < 1000; i++) await keyring(`k${i}:1`);
    await keyring("k0:1"); // used again, so k1 is now the oldest
    await keyring("new:1");
    keyProvider.mockClear();
    await keyring("k0:1");
    expect(keyProvider).not.toHaveBeenCalled();
    await keyring("k1:1");
    expect(keyProvider).toHaveBeenCalledTimes(1);
  });

  it("refuses options, key ids and keys it can't use", async () => {
    const keyProvider = () => randomBytes(32);
    for (const keyTtlMs of [Number.NaN, -1, Number.POSITIVE_INFINITY])
      expect(() =>
        makeKeyring({ algorithm, keyId, keyProvider, keyTtlMs })
      ).toThrow("keyTtlMs");
    expect(() =>
      makeKeyring({ algorithm, keyId: "a" as never, keyProvider })
    ).toThrow("keyId must be a function");
    for (const bad of ["", undefined])
      await expect(
        makeKeyring({ algorithm, keyId: () => bad as string, keyProvider })(
          "a:1"
        )
      ).rejects.toThrow("no key id");
    await expect(
      makeKeyring({ algorithm, keyId, keyProvider: () => randomBytes(16) })(
        "a:1"
      )
    ).rejects.toThrow("32-byte");
    // A resolver has no stream to find a key with.
    expect(() => makeKeyResolver({ algorithm, keyId, keyProvider })).toThrow(
      "use makeKeyring"
    );
  });
});
