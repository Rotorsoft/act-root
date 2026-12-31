import {
  Activity,
  Boxes,
  Database,
  FileText,
  GanttChart,
  GitBranch,
  Layers,
  List,
} from "lucide-react";
import type { ReactNode } from "react";
import { trpc } from "../trpc.js";

export type Tab =
  | "log"
  | "timeline"
  | "streams"
  | "correlation"
  | "monitor"
  | "schema"
  | "cells"
  | "csv";

type TabDef = { id: Tab; label: string; icon: ReactNode };

const tabs: TabDef[] = [
  { id: "log", label: "Log", icon: <List size={14} /> },
  { id: "timeline", label: "Timeline", icon: <GanttChart size={14} /> },
  { id: "streams", label: "Streams", icon: <Database size={14} /> },
  { id: "correlation", label: "Correlation", icon: <GitBranch size={14} /> },
  { id: "monitor", label: "Monitor", icon: <Activity size={14} /> },
  { id: "schema", label: "Schema", icon: <Layers size={14} /> },
  { id: "cells", label: "Cells", icon: <Boxes size={14} /> },
  { id: "csv", label: "CSV", icon: <FileText size={14} /> },
];

type TabNavProps = {
  active: Tab;
  onChange: (tab: Tab) => void;
  /**
   * Blocked streams right now. `null` means unknown — the read failed,
   * and renders as a muted "?" instead of no badge at all,
   * which would read as "nothing is blocked".
   */
  blockedCount?: number | null;
};

export function TabNav({ active, onChange, blockedCount }: TabNavProps) {
  // Shown only on a database that runs cells.
  const cells = trpc.cells.useQuery(undefined, {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const shown = tabs.filter((tab) => tab.id !== "cells" || cells.data);
  return (
    <div className="flex border-b border-zinc-800 bg-zinc-925">
      {shown.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`flex items-center gap-1.5 px-4 py-2 text-xs font-medium transition ${
            active === tab.id
              ? "border-b-2 border-emerald-500 text-emerald-400"
              : "text-zinc-500 hover:text-zinc-300"
          }`}
        >
          {tab.icon}
          {tab.label}
          {tab.id === "monitor" && blockedCount === null && (
            <span
              className="ml-0.5 rounded-full bg-zinc-700 px-1.5 py-0.5 text-[9px] font-bold leading-none text-zinc-200"
              title="Blocked count unknown — the drain status could not be read"
            >
              ?
            </span>
          )}
          {tab.id === "monitor" && blockedCount != null && blockedCount > 0 && (
            <span className="ml-0.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-bold leading-none text-white">
              {blockedCount}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
