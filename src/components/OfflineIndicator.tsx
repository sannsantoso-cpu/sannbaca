import React, { useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  hasBottomToolbar?: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ hasBottomToolbar = false }) => {
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);

  if (isOnline || dismissed) return null;

  return (
    <div
      role="status"
      className={`fixed left-3 right-3 sm:right-auto sm:left-4 z-40 flex items-center justify-between gap-2 rounded-full bg-[#24211E]/95 border border-white/15 px-3.5 py-2 text-xs font-medium text-[#FDFBF7] shadow-lg backdrop-blur-md transition-all ${
        hasBottomToolbar
          ? 'bottom-[calc(max(0.625rem,env(safe-area-inset-bottom))+68px)]'
          : 'bottom-[max(1rem,env(safe-area-inset-bottom))]'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-3.5 h-3.5 text-[#D96B27] shrink-0" />
        <span className="truncate">Mode Offline — Komik lokal tetap siap dibaca</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Tutup status offline"
        className="p-1 rounded-full hover:bg-white/15 text-zinc-300 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
