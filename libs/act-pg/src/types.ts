/** The public types of this package. */

/** A tenant a cell has admitted; `frozen_at` is set while it is frozen. */
export type CellTenant = {
  readonly tenant: string;
  readonly frozen_at?: Date;
};
