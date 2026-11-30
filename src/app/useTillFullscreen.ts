import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The till's "sell only" mode (R4.6e, moved from App.tsx unchanged): the
 * navigation is hidden and, where the browser allows it, the page goes full
 * screen. Leaving the browser's full screen (Escape, the system's back
 * gesture) leaves the mode too; leaving the app leaves the browser's full
 * screen.
 */
export function useTillFullscreen() {
  const [fullscreen, setFullscreen] = useState(false);
  // Whether the browser's own full screen was entered, so only ours is left.
  const nativeEnteredRef = useRef(false);

  const toggle = useCallback(() => {
    const next = !fullscreen;
    setFullscreen(next);
    if (next) {
      try {
        const req = document.documentElement.requestFullscreen?.();
        if (req && typeof req.then === 'function') {
          req
            .then(() => {
              nativeEnteredRef.current = true;
            })
            .catch(() => {
              nativeEnteredRef.current = false;
            });
        }
      } catch {
        nativeEnteredRef.current = false;
      }
    } else {
      nativeEnteredRef.current = false;
      try {
        if (document.fullscreenElement) void document.exitFullscreen?.();
      } catch {
        // The browser refused; the mode is left anyway.
      }
    }
  }, [fullscreen]);

  useEffect(() => {
    const handleChange = () => {
      if (nativeEnteredRef.current && !document.fullscreenElement) {
        nativeEnteredRef.current = false;
        setFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleChange);
      if (nativeEnteredRef.current && document.fullscreenElement) {
        nativeEnteredRef.current = false;
        try {
          void document.exitFullscreen?.();
        } catch {
          // The browser refused; nothing else to do on the way out.
        }
      }
    };
  }, []);

  return { fullscreen, toggle };
}
