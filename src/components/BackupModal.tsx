import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  DatabaseBackup,
  Download,
  Highlighter,
  Languages,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { getLibraryStorageStats } from '../services/libraryDb';
import {
  exportLibraryBackup,
  importLibraryBackup,
  type BackupRestoreResult,
} from '../services/backupService';
import type { AppearanceSettings } from '../types/comic';

interface BackupModalProps {
  open: boolean;
  darkMode?: boolean;
  appearance: AppearanceSettings;
  onClose: () => void;
  onRestored: (result: BackupRestoreResult) => Promise<void>;
  onToast: (message: string, type?: 'info' | 'error') => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  darkMode = false,
  appearance,
  onClose,
  onRestored,
  onToast,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [includeSmallFiles, setIncludeSmallFiles] = useState(true);
  const [busyMode, setBusyMode] = useState<'export' | 'import' | null>(null);
  const [stats, setStats] = useState({
    comicsCount: 0,
    bookmarksCount: 0,
    highlightsCount: 0,
    translationsCount: 0,
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    void getLibraryStorageStats().then((s) => {
      if (active) setStats(s);
    });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleExport = async () => {
    setBusyMode('export');
    try {
      const res = await exportLibraryBackup(appearance, { includeSmallFiles });
      const parts = [
        `${res.comicsCount} buku`,
        `${res.bookmarksCount} bookmark`,
        `${res.highlightsCount} sorotan`,
        `${res.translationsCount} terjemahan`,
      ];
      onToast(
        `Cadangan disimpan (${res.filename}): ${parts.join(', ')}.`,
        'info'
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal membuat file cadangan.',
        'error'
      );
    } finally {
      setBusyMode(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyMode('import');
    try {
      const result = await importLibraryBackup(file);
      await onRestored(result);
      const updatedStats = await getLibraryStorageStats();
      setStats(updatedStats);
      const missingNote =
        result.missingFilesCount > 0
          ? ` (${result.missingFilesCount} buku besar perlu ditautkan ulang saat dibuka).`
          : '.';
      onToast(
        `Pulih: ${result.comicsRestored} buku, ${result.bookmarksRestored} bookmark, ${result.highlightsRestored} sorotan, ${result.translationsRestored} terjemahan${missingNote}`,
        'info'
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal memulihkan cadangan.',
        'error'
      );
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div
      className="liquid-modal-backdrop fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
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
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#D96B27]/18 text-[#E88340] flex items-center justify-center shrink-0">
              <DatabaseBackup className="w-5 h-5" strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold tracking-tight leading-tight">
                Cadangkan & Pulihkan Data
              </h3>
              <p className={`text-[11px] ${darkMode ? 'text-zinc-400' : 'text-[#6E665B]'}`}>
                Simpan rak seri, progres baca, bookmark, sorotan & terjemahan offline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className={`min-w-[36px] min-h-[36px] p-2 rounded-full flex items-center justify-center cursor-pointer ${
              darkMode
                ? 'hover:bg-white/10 text-zinc-400 hover:text-zinc-100'
                : 'hover:bg-[#ECE6D8] text-[#6E665B]'
            }`}
          >
            <X className="w-4 h-4" strokeWidth={2.6} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Stats Overview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { icon: BookOpen, label: 'Buku', value: stats.comicsCount },
              { icon: Bookmark, label: 'Bookmark', value: stats.bookmarksCount },
              { icon: Highlighter, label: 'Sorotan', value: stats.highlightsCount },
              { icon: Languages, label: 'Terjemahan', value: stats.translationsCount },
            ].map(({ icon: Icon, label, value }) => (
              <div
                key={label}
                className={`rounded-2xl border p-3 ${
                  darkMode
                    ? 'bg-white/[0.06] border-white/10'
                    : 'bg-[#F7F4EC] border-[#E5DEC9]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[11px] mb-1 ${
                    darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#E07A38]" strokeWidth={2.5} />
                  <span>{label}</span>
                </div>
                <p className="text-lg font-bold tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          {/* Export Card */}
          <section
            className={`rounded-2xl border p-4 space-y-3 ${
              darkMode
                ? 'border-white/10 bg-white/[0.06]'
                : 'border-[#DFD7C5] bg-[#F7F4EC]/85'
            }`}
          >
            <div>
              <h4
                className={`text-sm font-bold ${
                  darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                }`}
              >
                Ekspor Cadangan (.json)
              </h4>
              <p
                className={`text-xs leading-relaxed mt-0.5 ${
                  darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                }`}
              >
                Unduh satu file cadangan berisi seluruh metadata buku, folder seri, halaman terakhir,
                bookmark, sorotan teks, cache terjemahan offline, dan tema tampilan.
              </p>
            </div>

            <label
              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer ${
                darkMode
                  ? 'bg-black/25 border-white/10'
                  : 'bg-white/80 border-[#E5DEC9]'
              }`}
            >
              <input
                type="checkbox"
                checked={includeSmallFiles}
                onChange={(e) => setIncludeSmallFiles(e.target.checked)}
                className="mt-0.5 accent-[#D96B27] w-4 h-4 rounded cursor-pointer"
              />
              <span
                className={`text-xs leading-snug ${
                  darkMode ? 'text-zinc-300' : 'text-[#4A443C]'
                }`}
              >
                <strong>Sertakan file buku ringan (≤8 MB)</strong> agar e-book & komik kecil bisa
                langsung dibuka setelah dipulihkan. File yang lebih besar tetap dicadangkan progres &
                catatan bacanya.
              </span>
            </label>

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={handleExport}
              className="w-full min-h-[42px] px-4 py-2.5 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] active:scale-[0.99] text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-all"
            >
              {busyMode === 'export' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" strokeWidth={2.5} />
              )}
              <span>{busyMode === 'export' ? 'Menyiapkan Cadangan...' : 'Ekspor Cadangan Sekarang'}</span>
            </button>
          </section>

          {/* Import Card */}
          <section
            className={`rounded-2xl border p-4 space-y-3 ${
              darkMode ? 'border-white/10 bg-white/[0.04]' : 'border-[#DFD7C5] bg-white'
            }`}
          >
            <div>
              <h4
                className={`text-sm font-bold ${
                  darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                }`}
              >
                Pulihkan dari File Cadangan
              </h4>
              <p
                className={`text-xs leading-relaxed mt-0.5 ${
                  darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                }`}
              >
                Menggabungkan data cadangan ke Library saat ini tanpa menghapus buku yang sudah ada.
                Jika file asli buku besar tidak ikut tertanam, cukup ketuk kartunya untuk menautkan
                kembali file aslinya.
              </p>
            </div>

            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => importInputRef.current?.click()}
              className={`w-full min-h-[42px] px-4 py-2.5 rounded-full active:scale-[0.99] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-all ${
                darkMode
                  ? 'bg-white text-[#1A1A20] hover:bg-zinc-200'
                  : 'bg-[#24211E] hover:bg-[#3A3530] text-[#FDFBF7]'
              }`}
            >
              {busyMode === 'import' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" strokeWidth={2.5} />
              )}
              <span>{busyMode === 'import' ? 'Memulihkan Data...' : 'Pilih File Cadangan (.json)'}</span>
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </section>
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t flex justify-end shrink-0 ${
            darkMode ? 'border-white/10 bg-black/25' : 'border-[#E5DEC9] bg-[#F7F4EC]'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[40px] px-6 py-2 rounded-full text-xs sm:text-sm font-semibold cursor-pointer ${
              darkMode
                ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#24211E]'
            }`}
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
