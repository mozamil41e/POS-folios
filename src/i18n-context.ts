import { createContext, useContext } from 'react';
import type { Language } from '../shared/types';
import { translations } from './i18n';

/**
 * The screen language for the whole tree (R4.5), so a screen reads its words
 * with useT() instead of `isAr ? '…' : '…'` (CLAUDE.md §8). App provides it;
 * the screens move to it one by one in R4.6.
 */
export const LanguageContext = createContext<Language>('ar');

export const useLang = (): Language => useContext(LanguageContext);

export type Translation = (typeof translations)[Language];

export const useT = (): Translation => translations[useLang()];
