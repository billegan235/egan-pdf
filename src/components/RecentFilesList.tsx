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
    <div className="bg-[#fffaf3] text-[#1c1915]">
      <div className="px-3 py-2 border-b border-[#cfc4b3] flex items-center justify-between gap-2 bg-[#ede6d9]">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1c1915]">
          <Clock className="w-3.5 h-3.5 text-[#85602e] shrink-0" />
          <span>Recent Files</span>
          <span className="text-[11px] text-[#6b6459]">
            {showCountCap ? `(${entries.length} / ${MAX_RECENT_FILES})` : `(${entries.length})`}
          </span>
        </div>
        {entries.length > 0 && (
          <button
            onClick={onClear}
            title="Clear Recent Files"
            className="flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-[#6b6459] hover:text-[#8f3d32] hover:bg-[#fffaf3] border border-transparent hover:border-[#cfc4b3] transition cursor-pointer"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="px-3 py-5 text-center text-xs text-[#6b6459]">{emptyMessage}</div>
      ) : (
        <div className={`${maxHeightClass} overflow-y-auto divide-y divide-[#d9d0c2]`}>
          {entries.map((entry) => {
            const folder = formatRecentFolder(entry.path);
            const relTime = formatRelativeTime(entry.openedAt);
            return (
              <button
                key={entry.path}
                onClick={() => onSelect(entry.path)}
                title={entry.path}
                className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[#f6f1e8] transition cursor-pointer group"
              >
                <FileText className="w-4 h-4 text-[#a67c3d] group-hover:text-[#0c1f33] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#1c1915] truncate">
                    {entry.name}
                  </div>
                  {folder && (
                    <div className="text-[11px] text-[#6b6459] truncate">{folder}</div>
                  )}
                </div>
                {relTime && (
                  <span className="text-[10px] text-[#6b6459] whitespace-nowrap shrink-0">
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
