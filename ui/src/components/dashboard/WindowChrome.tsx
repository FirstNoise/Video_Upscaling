import { useEffect, useState } from "react";

export function WindowChrome() {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let mounted = true;

    void window.electronAPI.isMaximized().then((value) => {
      if (mounted) {
        setIsMaximized(value);
      }
    });

    const unsubscribe = window.electronAPI.onMaximizedStateChanged((value) => {
      setIsMaximized(value);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return (
    <header
      className="flex h-14 items-center justify-between border-b border-white/8 bg-[linear-gradient(90deg,rgba(16,27,49,0.96),rgba(25,43,72,0.88),rgba(21,31,52,0.94))] px-5 backdrop-blur-xl"
      style={{ WebkitAppRegion: "drag" }}
    >
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-[0.28em] text-sky-200">AI Animation Remastering</div>
        <div className="mt-0.5 text-xs font-semibold text-white/95">Electron Workspace</div>
      </div>

      <div className="flex items-center gap-2" style={{ WebkitAppRegion: "no-drag" }}>
        <button
          type="button"
          onClick={() => window.electronAPI.openSettingsWindow()}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-100 transition hover:bg-white/10"
          aria-label="Open settings"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="opacity-90">
            <path d="M2.13127 13.6308C1.9492 12.5349 1.95521 11.434 2.13216 10.3695C3.23337 10.3963 4.22374 9.86798 4.60865 8.93871C4.99357 8.00944 4.66685 6.93557 3.86926 6.17581C4.49685 5.29798 5.27105 4.51528 6.17471 3.86911C6.9345 4.66716 8.0087 4.99416 8.93822 4.60914C9.86774 4.22412 10.3961 3.23332 10.369 2.13176C11.4649 1.94969 12.5658 1.9557 13.6303 2.13265C13.6036 3.23385 14.1319 4.22422 15.0612 4.60914C15.9904 4.99406 17.0643 4.66733 17.8241 3.86975C18.7019 4.49734 19.4846 5.27153 20.1308 6.1752C19.3327 6.93499 19.0057 8.00919 19.3907 8.93871C19.7757 9.86823 20.7665 10.3966 21.8681 10.3695C22.0502 11.4654 22.0442 12.5663 21.8672 13.6308C20.766 13.6041 19.7756 14.1324 19.3907 15.0616C19.0058 15.9909 19.3325 17.0648 20.1301 17.8245C19.5025 18.7024 18.7283 19.4851 17.8247 20.1312C17.0649 19.3332 15.9907 19.0062 15.0612 19.3912C14.1316 19.7762 13.6033 20.767 13.6303 21.8686C12.5344 22.0507 11.4335 22.0447 10.3691 21.8677C10.3958 20.7665 9.86749 19.7761 8.93822 19.3912C8.00895 19.0063 6.93508 19.333 6.17532 20.1306C5.29749 19.503 4.51479 18.7288 3.86862 17.8252C4.66667 17.0654 4.99367 15.9912 4.60865 15.0616C4.22363 14.1321 3.23284 13.6038 2.13127 13.6308ZM11.9997 15.0002C13.6565 15.0002 14.9997 13.657 14.9997 12.0002C14.9997 10.3433 13.6565 9.00018 11.9997 9.00018C10.3428 9.00018 8.99969 10.3433 8.99969 12.0002C8.99969 13.657 10.3428 15.0002 11.9997 15.0002Z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => window.electronAPI.minimize()}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-100 transition hover:bg-white/10"
          aria-label="Minimize"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3 7.25H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <button
          type="button"
          onClick={async () => {
            if (isMaximized) {
              await window.electronAPI.unmaximize();
            } else {
              await window.electronAPI.maximize();
            }
          }}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-100 transition hover:bg-white/10"
          aria-label={isMaximized ? "Restore window" : "Maximize"}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            {isMaximized ? (
              <>
                <path
                  d="M5 3.5H9.2C9.91797 3.5 10.5 4.08203 10.5 4.8V9"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <rect
                  x="3.2"
                  y="5.2"
                  width="6.6"
                  height="5.6"
                  rx="0.9"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
              </>
            ) : (
              <rect x="3" y="3" width="8" height="8" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
            )}
          </svg>
        </button>
        <button
          type="button"
          onClick={() => window.electronAPI.close()}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-300/20 bg-rose-400/10 text-rose-100 transition hover:bg-rose-500/20"
          aria-label="Close"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M4 4L10 10M10 4L4 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}
