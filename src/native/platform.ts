// Läuft die App als installierte Android-App (Capacitor) oder im Browser?
import { Capacitor } from '@capacitor/core';

export const isNative = (): boolean => Capacitor.isNativePlatform();

/**
 * Adresse der Liga-Datei. Im Browser liegt sie neben der App auf GitHub Pages; die Android-App
 * lädt sie von dort. Beim Bauen über VITE_LIGA_URL überschreibbar.
 */
export const LIGA_URL: string = import.meta.env.VITE_LIGA_URL || (isNative() ? 'https://schwurbler1414.github.io/apptest/liga/pool.json' : './liga/pool.json');

/** Hier liegen die veröffentlichten Android-Pakete. */
export const RELEASES_URL = 'https://github.com/Schwurbler1414/apptest/releases';
