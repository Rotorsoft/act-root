/** The public types of this package. */

/** A tenant a cell has admitted; `frozen_at` is set while it is frozen. */
export type CellTenant = {
  readonly tenant: string;
  readonly frozen_at?: Date;
};

/** What `PostgresStore.purge` deleted. */
export type PurgeResult = {
  readonly events: number;
  /** The streams they were in, by name. */
  readonly streams: string[];
};

/** What `relocate` copied. */
export type RelocateResult = {
  readonly events: number;
  readonly subscriptions: number;
  /**
   * The targets in the new cell that serve every tenant and may read these
   * events, by name. They see the copied events as new.
   */
  readonly shared_targets: string[];
};
