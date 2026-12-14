import { useEffect, useState } from 'react';
import { BrandMark } from './BrandMark';

export function SplashOverlay() {
  const [fading, setFading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFading(true), 680);
    const doneTimer = setTimeout(() => setDismissed(true), 1040);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  if (dismissed) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#070709] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        opacity: fading ? 0 : 1,
        transform: fading ? 'scale(1.02)' : 'scale(1)',
      }}
    >
      <BrandMark size={60} />
      <span className="mt-4 text-[17px] font-medium tracking-[0.18em] text-[#F5F4F0]">
        CASA
      </span>
    </div>
  );
}
