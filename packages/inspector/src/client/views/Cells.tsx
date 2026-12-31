import { RefreshCw, Snowflake } from "lucide-react";
import { useState } from "react";
import { ReadFailed } from "../components/ReadFailed.js";
import { trpc } from "../trpc.js";

const PAGE = 200;

/**
 * Cells view.
 *
 * The cells of the connected database, from its tenant directory
 * (`act.tenants`): how many tenants each holds, how many are frozen, and
 * where one tenant lives. Read only: freezing, moving and purging a tenant
 * stay with the app's operators, in code.
 *
 * The counts load once and stay until Refresh, like the Schema view. The
 * tenant list follows the selected cell and the search box.
 */
export function Cells() {
  const [cell, setCell] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");

  const cells = trpc.cells.useQuery(undefined, {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const tenants = trpc.cellTenants.useQuery(
    { cell, search: search.trim() || undefined, limit: PAGE },
    { placeholderData: (previous) => previous }
  );
  const utils = trpc.useUtils();
  const refresh = () => {
    void utils.cells.invalidate();
    void utils.cellTenants.invalidate();
  };

  if (cells.error)
    return (
      <ReadFailed
        title="Couldn't read the cells"
        detail={cells.error.message}
        onRetry={refresh}
      />
    );
  if (!cells.data)
    return (
      <div className="p-6 text-xs text-zinc-500">
        {cells.isLoading ? "Loading…" : "This database runs no cells."}
      </div>
    );

  const { cells: list, here } = cells.data;
  const all = list.reduce(
    (sum, c) => ({
      tenants: sum.tenants + c.tenants,
      frozen: sum.frozen + c.frozen,
    }),
    { tenants: 0, frozen: 0 }
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-wrap gap-3 border-b border-zinc-800 bg-zinc-925 px-4 py-3">
        <CellCard
          name="All cells"
          tenants={all.tenants}
          frozen={all.frozen}
          selected={cell === undefined}
          onSelect={() => setCell(undefined)}
        />
        {list.map((c) => (
          <CellCard
            key={c.cell}
            name={c.cell}
            tenants={c.tenants}
            frozen={c.frozen}
            here={c.cell === here}
            selected={cell === c.cell}
            onSelect={() => setCell(c.cell)}
          />
        ))}
      </div>

      <div className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-925 px-4 py-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            cell ? `Find a tenant in ${cell}...` : "Find a tenant in any cell..."
          }
          className="w-64 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-emerald-600"
        />
        {tenants.data && (
          <span className="text-xs text-zinc-400">
            <span className="font-medium text-zinc-200">
              {tenants.data.total.toLocaleString()}
            </span>{" "}
            {tenants.data.total === 1 ? "tenant" : "tenants"}
            {tenants.data.total > tenants.data.tenants.length &&
              `, the first ${tenants.data.tenants.length} shown`}
          </span>
        )}
        <button
          type="button"
          onClick={refresh}
          title="Read the directory again"
          className="ml-auto flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
        >
          <RefreshCw size={12} />
          Refresh
        </button>
      </div>

      {tenants.error ? (
        <ReadFailed
          title="Couldn't read the tenants"
          detail={tenants.error.message}
          onRetry={refresh}
        />
      ) : (
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-zinc-925 text-left text-[10px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2 font-medium">Tenant</th>
              <th className="px-4 py-2 font-medium">Cell</th>
              <th className="px-4 py-2 font-medium">Got a cell</th>
              <th className="px-4 py-2 font-medium">Frozen</th>
            </tr>
          </thead>
          <tbody>
            {tenants.data?.tenants.map((t) => (
              <tr
                key={t.tenant}
                className="border-t border-zinc-900 hover:bg-zinc-900"
              >
                <td className="px-4 py-1.5 font-mono text-zinc-200">
                  {t.tenant}
                </td>
                <td className="px-4 py-1.5 font-mono text-zinc-400">
                  {t.cell}
                </td>
                <td className="px-4 py-1.5 text-zinc-400">
                  {date(t.createdAt)}
                </td>
                <td className="px-4 py-1.5">
                  {t.frozenAt === null ? (
                    <span className="text-zinc-600">—</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sky-300">
                      <Snowflake size={11} />
                      {date(t.frozenAt)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {tenants.data?.tenants.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                  {search.trim()
                    ? `No tenant's name holds "${search.trim()}".`
                    : "No tenants yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

function date(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleString();
}

function CellCard({
  name,
  tenants,
  frozen,
  here,
  selected,
  onSelect,
}: {
  name: string;
  tenants: number;
  frozen: number;
  here?: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`min-w-36 rounded-md border px-3 py-2 text-left transition ${
        selected
          ? "border-emerald-600 bg-zinc-900"
          : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"
      }`}
    >
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500">
        <span className="font-mono normal-case text-zinc-300">{name}</span>
        {here && (
          <span
            className="rounded bg-emerald-900/60 px-1 text-[9px] text-emerald-300"
            title="The cell this connection is on"
          >
            here
          </span>
        )}
      </div>
      <div className="text-2xl font-semibold text-zinc-200">
        {tenants.toLocaleString()}
      </div>
      <div
        className={`text-[11px] ${frozen > 0 ? "text-sky-300" : "text-zinc-600"}`}
      >
        {frozen.toLocaleString()} frozen
      </div>
    </button>
  );
}
