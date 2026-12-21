import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, X, CheckCircle2, Terminal, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  bare?: boolean;
  darkMode?: boolean;
  surfaceClassName?: string;
  bareClassName?: string;
  tabIndex?: number;
  onActionClick?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  bare = false,
  darkMode = false,
  surfaceClassName = 'glass-surface text-[#1d1d1f]',
  bareClassName = '',
  tabIndex,
  onActionClick,
}) => {
  const { isInstallable, isInstalled, isIOS, isNativeApp, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showApkGuide, setShowApkGuide] = useState(false);

  if (isNativeApp) {
    return null;
  }

  const handleOpenGuide = () => {
    onActionClick?.();
    if (!isInstalled && isIOS) {
      setShowIOSGuide(true);
    } else {
      setShowApkGuide(true);
    }
  };

  const modals =
    showIOSGuide || showApkGuide
      ? createPortal(
          <>
            {showIOSGuide && (
              <div
                className="liquid-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
                onClick={() => setShowIOSGuide(false)}
              >
                <div
                  className={`liquid-modal-panel w-full max-w-sm max-h-[88dvh] overflow-y-auto rounded-3xl border p-6 shadow-2xl ${
                    darkMode
                      ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
                      : 'bg-[#FDFBF7] border-[#D8D0C0] text-[#24211E]'
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-bold tracking-tight">Pasang di iPhone / iPad</h3>
                    <button
                      type="button"
                      onClick={() => setShowIOSGuide(false)}
                      className={`min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center cursor-pointer ${
                        darkMode
                          ? 'hover:bg-white/10 text-zinc-400 hover:text-zinc-100'
                          : 'hover:bg-[#ECE6D8] text-[#6E665B]'
                      }`}
                    >
                      <X className="w-4 h-4" strokeWidth={2.6} />
                    </button>
                  </div>
                  <ol
                    className={`space-y-2 text-sm leading-relaxed ${
                      darkMode ? 'text-zinc-300' : 'text-[#4A443C]'
                    }`}
                  >
                    <li>1. Ketuk tombol <strong>Bagikan (Share)</strong> di bilah Safari.</li>
                    <li>2. Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama</strong>.</li>
                  </ol>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className={`mt-5 w-full min-h-[44px] rounded-full text-sm font-semibold cursor-pointer ${
                      darkMode
                        ? 'bg-[#D96B27] hover:bg-[#C25B1C] text-white'
                        : 'bg-[#24211E] text-[#FDFBF7]'
                    }`}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            )}

            {showApkGuide && (
              <div
                className="liquid-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
                onClick={() => setShowApkGuide(false)}
              >
                <div
                  className={`liquid-modal-panel w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-3xl border p-6 shadow-2xl ${
                    darkMode
                      ? 'bg-[#1A1A20]/94 backdrop-blur-2xl border-white/14 text-zinc-100'
                      : 'bg-[#FDFBF7] border-[#D8D0C0] text-[#24211E]'
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-5 h-5 text-[#D96B27]" strokeWidth={2.5} />
                      <h3 className="text-lg font-bold tracking-tight">Siap untuk Android (APK)</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowApkGuide(false)}
                      className={`min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center cursor-pointer ${
                        darkMode
                          ? 'hover:bg-white/10 text-zinc-400 hover:text-zinc-100'
                          : 'hover:bg-[#ECE6D8] text-[#6E665B]'
                      }`}
                    >
                      <X className="w-4 h-4" strokeWidth={2.6} />
                    </button>
                  </div>

                  <div
                    className={`space-y-3 text-xs sm:text-sm leading-relaxed ${
                      darkMode ? 'text-zinc-300' : 'text-[#4A443C]'
                    }`}
                  >
                    <div
                      className={`rounded-2xl p-3.5 border ${
                        darkMode
                          ? 'bg-white/[0.06] border-white/10'
                          : 'bg-[#F2EDE2] border-[#E2DBD0]'
                      }`}
                    >
                      <p
                        className={`font-semibold flex items-center gap-1.5 mb-1 ${
                          darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                        }`}
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            darkMode ? 'text-emerald-400' : 'text-emerald-700'
                          }`}
                          strokeWidth={2.5}
                        />
                        Cara 1: Pasang Langsung di HP Android
                      </p>
                      <p>
                        {isInstallable
                          ? 'Tekan tombol "Pasang App" di header atau menu Chrome lalu pilih "Tambahkan ke layar utama" untuk memasang aplikasi offline.'
                          : 'Buka URL aplikasi ini di Chrome Android, lalu ketuk menu titik tiga dan pilih "Tambahkan ke layar utama" (Install App) untuk memasangnya layaknya aplikasi native offline.'}
                      </p>
                    </div>

                    <div
                      className={`rounded-2xl p-3.5 border ${
                        darkMode
                          ? 'bg-white/[0.06] border-white/10'
                          : 'bg-[#F2EDE2] border-[#E2DBD0]'
                      }`}
                    >
                      <p
                        className={`font-semibold flex items-center gap-1.5 mb-1 ${
                          darkMode ? 'text-zinc-100' : 'text-[#24211E]'
                        }`}
                      >
                        <Terminal className="w-4 h-4 text-[#D96B27] shrink-0" strokeWidth={2.5} />
                        Cara 2: Kompilasi File .APK (Capacitor)
                      </p>
                      <p className="mb-2">
                        Proyek native Android (
                        <code
                          className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                            darkMode ? 'bg-white/10 text-zinc-100' : 'bg-white'
                          }`}
                        >
                          android/
                        </code>
                        ) dan workflow otomatis GitHub Actions sudah tersedia. Jalankan di komputer dengan Android SDK atau lewat GitHub Actions:
                      </p>
                      <pre
                        className={`font-mono text-[11px] p-2.5 rounded-xl overflow-x-auto ${
                          darkMode
                            ? 'bg-black/50 text-zinc-100 border border-white/10'
                            : 'bg-[#24211E] text-[#FDFBF7]'
                        }`}
                      >
                        npm run android:apk
                      </pre>
                    </div>
                  </div>

                  {isInstallable && !isInstalled && (
                    <button
                      type="button"
                      onClick={async () => {
                        await install();
                        setShowApkGuide(false);
                      }}
                      className="mt-4 w-full min-h-[44px] rounded-full bg-[#D96B27] hover:bg-[#C25B1C] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" strokeWidth={2.5} />
                      Pasang Sekarang
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowApkGuide(false)}
                    className={`mt-2.5 w-full min-h-[42px] rounded-full text-xs font-semibold cursor-pointer ${
                      darkMode
                        ? 'bg-white/10 hover:bg-white/18 text-zinc-100'
                        : 'bg-[#ECE6D8] hover:bg-[#E2DBD0] text-[#24211E]'
                    }`}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            )}
          </>,
          document.body
        )
      : null;

  return (
    <>
      {bare ? (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={handleOpenGuide}
          title={!isInstalled && isInstallable ? 'Pasang Aplikasi / Info APK' : 'Info Aplikasi Android (APK)'}
          aria-label="Pasang Aplikasi / Info APK"
          className={`h-[36px] w-[36px] sm:h-[38px] sm:w-[38px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${bareClassName}`}
        >
          {!isInstalled && isInstallable ? (
            <Download className="w-[18px] h-[18px] text-[#FF9D5C] shrink-0" strokeWidth={2.4} />
          ) : (
            <Smartphone className="w-[18px] h-[18px] shrink-0" strokeWidth={2.4} />
          )}
        </button>
      ) : (
        <div className="flex items-center gap-1.5 shrink-0">
          {compact ? (
            <button
              type="button"
              onClick={handleOpenGuide}
              title={!isInstalled && isInstallable ? 'Pasang Aplikasi / Info APK' : 'Info Aplikasi Android (APK)'}
              aria-label="Pasang Aplikasi / Info APK"
              className={`min-h-[40px] min-w-[40px] p-2 rounded-full ${
                !isInstalled && isInstallable
                  ? 'bg-[#D96B27] hover:bg-[#C25B1C] text-white shadow-md'
                  : surfaceClassName
              } text-xs font-semibold transition-all flex items-center justify-center shrink-0 cursor-pointer active:scale-95`}
            >
              {!isInstalled && isInstallable ? (
                <Download className="w-[18px] h-[18px] shrink-0" strokeWidth={2.5} />
              ) : (
                <Smartphone className="w-[18px] h-[18px] text-[#D96B27] shrink-0" strokeWidth={2.5} />
              )}
            </button>
          ) : (
            <>
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={() => {
                    onActionClick?.();
                    install();
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-full bg-[#D96B27] hover:bg-[#C25B1C] active:scale-95 text-white text-xs sm:text-sm font-semibold shadow-md transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                  <span>Pasang App</span>
                </button>
              )}

              {!isInstalled && isIOS && (
                <button
                  type="button"
                  onClick={() => {
                    onActionClick?.();
                    setShowIOSGuide(true);
                  }}
                  className={`min-h-[40px] px-3 py-2 rounded-full ${surfaceClassName} text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer`}
                >
                  <Share className="w-3.5 h-3.5 text-[#D96B27] shrink-0" strokeWidth={2.5} />
                  <span>Pasang iOS</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onActionClick?.();
                  setShowApkGuide(true);
                }}
                title="Info Build APK Android"
                className={`min-h-[40px] px-3 py-2 rounded-full ${surfaceClassName} text-xs sm:text-sm font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-95`}
              >
                <Smartphone className="w-4 h-4 text-[#D96B27] shrink-0" strokeWidth={2.5} />
                <span>APK</span>
              </button>
            </>
          )}
        </div>
      )}

      {modals}
    </>
  );
};
