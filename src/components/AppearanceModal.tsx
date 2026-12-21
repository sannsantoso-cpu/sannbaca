import React, { useRef, useState } from 'react';
import { Check, ImagePlus, Palette, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import type { AppearanceSettings, WallpaperPreset } from '../types/comic';
import { processCustomWallpaperFile } from '../hooks/useAppearanceSettings';

interface AppearanceModalProps {
  open: boolean;
  darkMode?: boolean;
  settings: AppearanceSettings;
  onClose: () => void;
  onSelectPreset: (preset: WallpaperPreset) => void;
  onUploadWallpaper: (dataUrl: string) => void;
  onClearCustomWallpaper: () => void;
  onChangeDim: (dim: number) => void;
  onResetDefault: () => void;
  onToast: (message: string, type?: 'info' | 'error') => void;
}

const PRESET_OPTIONS: Array<{
  id: Exclude<WallpaperPreset, 'custom'>;
  label: string;
  subtitle: string;
  swatchClass: string;
  isDark?: boolean;
}> = [
  {
    id: 'warm-paper',
    label: 'Kertas Hangat',
    subtitle: 'Default · Putih hangat',
    swatchClass: 'wallpaper-warm-paper border-[#D8D0C0]',
  },
  {
    id: 'ivory-paper',
    label: 'Kertas Gading',
    subtitle: 'Krem klasik',
    swatchClass: 'wallpaper-ivory-paper border-[#CFC2AA]',
  },
  {
    id: 'crisp-white',
    label: 'Putih Bersih',
    subtitle: 'Minimalis terang',
    swatchClass: 'wallpaper-crisp-white border-zinc-300',
  },
  {
    id: 'pastel-glass',
    label: 'Pastel Kaca',
    subtitle: 'Gradien lembut',
    swatchClass: 'library-glass-bg border-indigo-200',
  },
  {
    id: 'dark-slate',
    label: 'Gelap Malam',
    subtitle: 'Nyaman malam hari',
    swatchClass: 'wallpaper-dark-slate border-zinc-700',
    isDark: true,
  },
];

export const AppearanceModal: React.FC<AppearanceModalProps> = ({
  open,
  darkMode = false,
  settings,
  onClose,
  onSelectPreset,
  onUploadWallpaper,
  onClearCustomWallpaper,
  onChangeDim,
  onResetDefault,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processingUpload, setProcessingUpload] = useState(false);

  if (!open) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingUpload(true);
    try {
      const dataUrl = await processCustomWallpaperFile(file);
      onUploadWallpaper(dataUrl);
      onToast('Wallpaper kustom berhasil diterapkan.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memproses gambar wallpaper.', 'error');
    } finally {
      setProcessingUpload(false);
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
              <Palette className="w-5 h-5" strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold tracking-tight leading-tight">
                Tampilan & Latar Belakang
              </h3>
              <p className={`text-[11px] ${darkMode ? 'text-zinc-400' : 'text-[#6E665B]'}`}>
                Atur wallpaper rak buku sesuai seleramu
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

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Wallpaper Presets Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h4
                className={`text-xs font-bold uppercase tracking-wider ${
                  darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                }`}
              >
                Wallpaper Latar
              </h4>
              <button
                type="button"
                onClick={() => {
                  onResetDefault();
                  onToast('Tampilan dikembalikan ke Kertas Hangat standar.', 'info');
                }}
                className="text-xs font-semibold text-[#E07A38] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.6} />
                <span>Reset Default</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {PRESET_OPTIONS.map((preset) => {
                const isSelected = settings.wallpaperPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectPreset(preset.id)}
                    className={`group relative rounded-2xl p-2 text-left border-2 transition-all cursor-pointer ${
                      isSelected
                        ? darkMode
                          ? 'border-[#D96B27] bg-[#D96B27]/15 shadow-sm'
                          : 'border-[#D96B27] bg-[#FFF8F2] shadow-sm'
                        : darkMode
                          ? 'border-white/10 bg-white/[0.06] hover:border-white/25'
                          : 'border-[#E5DEC9] bg-white hover:border-[#CFC7B6]'
                    }`}
                  >
                    <div
                      className={`h-14 w-full rounded-xl border ${preset.swatchClass} mb-2 relative overflow-hidden`}
                    >
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#D96B27] text-white flex items-center justify-center shadow">
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div className="px-0.5">
                      <p
                        className={`text-xs font-bold truncate ${
                          darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                        }`}
                      >
                        {preset.label}
                      </p>
                      <p
                        className={`text-[10px] truncate ${
                          darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                        }`}
                      >
                        {preset.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}

              {/* Custom Wallpaper Slot (Integrated Upload / Change / Delete) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (processingUpload) return;
                  if (settings.customWallpaperUrl) {
                    onSelectPreset('custom');
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (processingUpload) return;
                    if (settings.customWallpaperUrl) onSelectPreset('custom');
                    else fileInputRef.current?.click();
                  }
                }}
                className={`group relative rounded-2xl p-2 text-left border-2 transition-all cursor-pointer ${
                  settings.wallpaperPreset === 'custom'
                    ? darkMode
                      ? 'border-[#D96B27] bg-[#D96B27]/15 shadow-sm'
                      : 'border-[#D96B27] bg-[#FFF8F2] shadow-sm'
                    : darkMode
                      ? 'border-white/10 bg-white/[0.06] hover:border-white/25'
                      : 'border-[#E5DEC9] bg-white hover:border-[#CFC7B6]'
                }`}
              >
                <div
                  className={`h-14 w-full rounded-xl border mb-2 relative overflow-hidden flex items-center justify-center ${
                    darkMode
                      ? 'border-white/12 bg-white/[0.08]'
                      : 'border-[#DFD7C5] bg-[#EFECE3]'
                  }`}
                  style={
                    settings.customWallpaperUrl
                      ? {
                          backgroundImage: `url(${settings.customWallpaperUrl})`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }
                      : undefined
                  }
                >
                  {!settings.customWallpaperUrl && (
                    <div
                      className={`flex flex-col items-center gap-0.5 ${
                        darkMode ? 'text-zinc-300' : 'text-[#6E665B]'
                      }`}
                    >
                      <ImagePlus className="w-5 h-5" strokeWidth={2.5} />
                      <span className="text-[9px] font-semibold">
                        {processingUpload ? 'Memproses...' : 'Unggah'}
                      </span>
                    </div>
                  )}

                  {settings.wallpaperPreset === 'custom' && settings.customWallpaperUrl && (
                    <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#D96B27] text-white flex items-center justify-center shadow">
                      <Check className="w-3 h-3" strokeWidth={3} />
                    </span>
                  )}

                  {settings.customWallpaperUrl && (
                    <div className="absolute bottom-1 right-1 flex items-center gap-1">
                      <button
                        type="button"
                        disabled={processingUpload}
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        title="Ganti gambar"
                        aria-label="Ganti gambar wallpaper"
                        className={`w-6 h-6 rounded-full shadow flex items-center justify-center cursor-pointer disabled:opacity-50 border ${
                          darkMode
                            ? 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-100 border-white/20'
                            : 'bg-[#FDFBF7]/92 hover:bg-white text-[#24211E] border-[#D8D0C0]'
                        }`}
                      >
                        <Upload className="w-3 h-3" strokeWidth={2.6} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClearCustomWallpaper();
                          onToast('Wallpaper kustom dihapus.', 'info');
                        }}
                        title="Hapus gambar"
                        aria-label="Hapus wallpaper kustom"
                        className={`w-6 h-6 rounded-full hover:bg-red-600 hover:text-white shadow flex items-center justify-center cursor-pointer transition-colors border ${
                          darkMode
                            ? 'bg-zinc-900/90 text-zinc-100 border-white/20'
                            : 'bg-[#FDFBF7]/92 text-[#24211E] border-[#D8D0C0]'
                        }`}
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={2.6} />
                      </button>
                    </div>
                  )}
                </div>
                <div className="px-0.5">
                  <p
                    className={`text-xs font-bold truncate ${
                      darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                    }`}
                  >
                    Foto Kustom
                  </p>
                  <p
                    className={`text-[10px] truncate ${
                      darkMode ? 'text-zinc-400' : 'text-[#6E665B]'
                    }`}
                  >
                    {processingUpload
                      ? 'Memproses gambar...'
                      : settings.customWallpaperUrl
                        ? 'Ketuk ikon untuk ganti'
                        : 'Unggah dari perangkat'}
                  </p>
                </div>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFilePick}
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
            className="min-h-[40px] px-6 py-2 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] text-white text-xs sm:text-sm font-semibold shadow-sm cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
