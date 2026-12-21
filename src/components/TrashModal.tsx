import React, { useState } from 'react';
import { BookOpen, RotateCcw, Trash2, X } from 'lucide-react';
import type { ComicRecord } from '../types/comic';

interface TrashModalProps {
  open: boolean;
  darkMode?: boolean;
  items: ComicRecord[];
  onClose: () => void;
  onRestore: (ids: string[]) => Promise<void>;
  onDeletePermanently: (ids: string[]) => Promise<void>;
}

function formatDeletedAt(ts?: number): string {
  if (!ts) return 'Baru dihapus';
  const diffMins = Math.floor((Date.now() - ts) / 60000);
  if (diffMins < 1) return 'Baru saja';
  if (diffMins < 60) return `${diffMins} mnt lalu`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} hr lalu`;
}

function formatRemainingDays(ts?: number): string {
  if (!ts) return 'Sisa 30 hr';
  const elapsedDays = Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
  const remaining = Math.max(0, 30 - elapsedDays);
  return remaining === 0 ? 'Segera dihapus' : `Sisa ${remaining} hr`;
}

export const TrashModal: React.FC<TrashModalProps> = ({
  open,
  darkMode = false,
  items,
  onClose,
  onRestore,
  onDeletePermanently,
}) => {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    setConfirmEmpty(false);
    setConfirmDeleteId(null);
    onClose();
  };

  const handleRestoreAll = async () => {
    if (items.length === 0 || busy) return;
    setBusy(true);
    try {
      await onRestore(items.map((it) => it.id));
      setConfirmEmpty(false);
    } finally {
      setBusy(false);
    }
  };

  const handleEmptyTrash = async () => {
    if (items.length === 0 || busy) return;
    setBusy(true);
    try {
      await onDeletePermanently(items.map((it) => it.id));
      setConfirmEmpty(false);
      setConfirmDeleteId(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOne = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await onDeletePermanently([id]);
      setConfirmDeleteId(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="liquid-modal-backdrop fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={handleClose}
    >
      <div
        className={`liquid-modal-panel border rounded-3xl max-w-lg w-full max-h-[88dvh] flex flex-col shadow-2xl overflow-hidden ${
          darkMode
            ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
            : 'bg-[#FDFBF7] border-[#D8D0C0] text-[#24211E]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${
            darkMode ? 'border-white/10' : 'border-[#E5DEC9]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                darkMode ? 'bg-red-500/18 text-red-400' : 'bg-red-500/12 text-red-600'
              }`}
            >
              <Trash2 className="w-5 h-5" strokeWidth={2.5} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold tracking-tight leading-tight">
                Sampah ({items.length})
              </h3>
              <p className={`text-[11px] truncate ${darkMode ? 'text-zinc-400' : 'text-[#6E665B]'}`}>
                Pulihkan buku · Otomatis terhapus permanen setelah 30 hari
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup panel sampah"
            className={`min-w-[36px] min-h-[36px] p-2 rounded-full flex items-center justify-center cursor-pointer shrink-0 ${
              darkMode
                ? 'hover:bg-white/10 text-zinc-400 hover:text-zinc-100'
                : 'hover:bg-[#ECE6D8] text-[#6E665B]'
            }`}
          >
            <X className="w-4 h-4" strokeWidth={2.6} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {items.length === 0 ? (
            <div className="py-12 px-4 text-center flex flex-col items-center">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 ${
                  darkMode ? 'bg-white/[0.08] text-zinc-400' : 'bg-[#EFECE3] text-[#8A8073]'
                }`}
              >
                <Trash2 className="w-6 h-6" strokeWidth={2.5} />
              </div>
              <p
                className={`text-sm font-bold mb-1 ${
                  darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                }`}
              >
                Sampah kosong
              </p>
              <p
                className={`text-xs max-w-xs leading-relaxed ${
                  darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                }`}
              >
                Buku yang dipindahkan ke sampah akan tampil di sini sebelum dihapus permanen.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const isConfirming = confirmDeleteId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-2.5 sm:p-3 flex items-center gap-3 ${
                    darkMode
                      ? 'border-white/10 bg-white/[0.06]'
                      : 'border-[#E5DEC9] bg-[#F7F4EC]/75'
                  }`}
                >
                  <div
                    className={`w-11 h-16 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center ${
                      darkMode
                        ? 'bg-white/[0.08] border-white/12'
                        : 'bg-[#EAE3D2] border-[#D8D0C0]'
                    }`}
                  >
                    {item.coverThumb ? (
                      <img
                        src={item.coverThumb}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <BookOpen
                        className={`w-4 h-4 ${darkMode ? 'text-zinc-500' : 'text-[#8A8073]'}`}
                        strokeWidth={2.4}
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs sm:text-sm font-bold truncate ${
                        darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 truncate ${
                        darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                      }`}
                    >
                      <span
                        className={`uppercase font-mono font-semibold ${
                          darkMode ? 'text-zinc-200' : 'text-[#4A443C]'
                        }`}
                      >
                        {item.format || 'CBZ'}
                      </span>
                      {' · '}
                      {formatDeletedAt(item.trashedAt)}
                      {' · '}
                      <span className={darkMode ? 'text-amber-300/90' : 'text-amber-700'}>
                        {formatRemainingDays(item.trashedAt)}
                      </span>
                    </p>

                    {isConfirming && (
                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            darkMode ? 'text-red-400' : 'text-red-700'
                          }`}
                        >
                          Hapus permanen?
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteOne(item.id)}
                          className="min-h-[28px] px-2.5 py-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className={`min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                            darkMode
                              ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                              : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#24211E]'
                          }`}
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>

                  {!isConfirming && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRestore([item.id])}
                        title="Pulihkan ke Rak Buku"
                        aria-label="Pulihkan"
                        className={`min-h-[36px] min-w-[36px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition-colors ${
                          darkMode
                            ? 'bg-white/10 hover:bg-[#D96B27]/20 border-white/12 text-zinc-100 hover:text-[#FF9D5C]'
                            : 'bg-white hover:bg-[#D96B27]/12 border-[#DFD7C5] text-[#24211E] hover:text-[#D96B27]'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.5} />
                        <span className="hidden sm:inline">Pulihkan</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        title="Hapus Permanen"
                        aria-label="Hapus Permanen"
                        className={`min-h-[36px] min-w-[36px] p-2 rounded-xl border hover:bg-red-600 hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors ${
                          darkMode
                            ? 'bg-white/10 border-white/12 text-red-400'
                            : 'bg-white border-[#DFD7C5] text-red-600'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            darkMode ? 'border-white/10 bg-black/25' : 'border-[#E5DEC9] bg-[#F7F4EC]'
          }`}
        >
          {items.length > 0 ? (
            confirmEmpty ? (
              <div className="flex items-center gap-2 flex-wrap w-full justify-between">
                <span
                  className={`text-xs font-semibold ${
                    darkMode ? 'text-red-400' : 'text-red-700'
                  }`}
                >
                  Hapus permanen {items.length} buku di sampah?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(false)}
                    className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      darkMode
                        ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                        : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#24211E]'
                    }`}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEmptyTrash()}
                    className="min-h-[38px] px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRestoreAll()}
                    className={`min-h-[38px] px-4 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      darkMode
                        ? 'bg-white/10 hover:bg-white/18 border-white/12 text-zinc-100'
                        : 'bg-white hover:bg-[#ECE6D8] border-[#DFD7C5] text-[#24211E]'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#E07A38]" strokeWidth={2.5} />
                    <span>Pulihkan Semua</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmEmpty(true)}
                    className={`min-h-[38px] px-4 py-1.5 rounded-full border hover:bg-red-600 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${
                      darkMode
                        ? 'bg-red-500/15 border-red-400/30 text-red-300'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />
                    <span>Kosongkan</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  className={`min-h-[38px] px-5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                    darkMode
                      ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                      : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#24211E]'
                  }`}
                >
                  Tutup
                </button>
              </>
            )
          ) : (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[38px] px-6 py-1.5 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] text-white text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
