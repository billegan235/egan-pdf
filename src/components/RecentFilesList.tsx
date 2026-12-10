import React from "react";
import { Clock, FileText, Trash2 } from "lucide-react";
import { MAX_RECENT_FILES, formatRecentFolder, formatRelativeTime } from "../../electron/recentsLogic";
import type { RecentFileEntry } from "../../electron/types";

interface RecentFilesListProps {
  entries: RecentFileEntry[];
  onSelect: (filePath: string) => void;
  onClear: () => void;
  maxHeightClass?: string;
  showCountCap?: boolean;
  emptyMessage?: string;
}

export const RecentFilesList: React.FC<RecentFilesListProps> = ({
  entries,
  onSelect,
  onClear,
  maxHeightClass = "max-h-72",
  showCountCap = false,
  emptyMessage = "No recent files yet — files you open or save appear here.",
}) => {
  return (
    <div>
      <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2 bg-slate-900/90">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>Recent Files</span>
          <span className="text-[11px] text-slate-400">
            {showCountCap ? `(${entries.length} / ${MAX_RECENT_FILES})` : `(${entries.length})`}
          </span>
        </div>
        {entries.length > 0 && (
          <button
            onClick={onClear}
            title="Clear Recent Files"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="px-3 py-5 text-center text-xs text-slate-400">{emptyMessage}</div>
      ) : (
        <div className={`${maxHeightClass} overflow-y-auto divide-y divide-slate-800/60`}>
          {entries.map((entry) => {
            const folder = formatRecentFolder(entry.path);
            const relTime = formatRelativeTime(entry.openedAt);
            return (
              <button
                key={entry.path}
                onClick={() => onSelect(entry.path)}
                title={entry.path}
                className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-800/80 transition cursor-pointer group"
              >
                <FileText className="w-4 h-4 text-sky-400/80 group-hover:text-sky-300 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-100 truncate">
                    {entry.name}
                  </div>
                  {folder && (
                    <div className="text-[11px] text-slate-400 truncate">{folder}</div>
                  )}
                </div>
                {relTime && (
                  <span className="text-[10px] text-slate-500 whitespace-nowrap shrink-0">
                    {relTime}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
