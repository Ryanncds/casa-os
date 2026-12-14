import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';

const STORAGE_PREFIX = 'casa_os_v1:';

export function isNativeIos(): boolean {
  return Capacitor.isNativePlatform();
}

export function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocalJson<T>(key: string, value: T): void {
  const serialized = JSON.stringify(value);
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
  } catch {
    // Ignore storage quota errors
  }

  if (Capacitor.isNativePlatform()) {
    void Preferences.set({ key: `${STORAGE_PREFIX}${key}`, value: serialized }).catch(() => undefined);
  }
}

export async function hydrateFromPreferences<T>(key: string): Promise<T | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { value } = await Preferences.get({ key: `${STORAGE_PREFIX}${key}` });
    if (!value) return null;
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function triggerHaptic(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  if (!Capacitor.isNativePlatform()) return;
  const impactStyle =
    style === 'heavy'
      ? ImpactStyle.Heavy
      : style === 'medium'
        ? ImpactStyle.Medium
        : ImpactStyle.Light;
  void Haptics.impact({ style: impactStyle }).catch(() => undefined);
}
