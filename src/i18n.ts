// src/i18n.ts
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

import enTranslations from '../translations/locales/en.json';
import zhHantTranslations from '../translations/locales/zh-Hant.json';
import labZhHantTranslations from '../translations/locales/lab-zh-Hant.json';
import deTranslations from '../translations/locales/de.json';
import itTranslations from '../translations/locales/it.json';
import esTranslations from '../translations/locales/es.json';
import arTranslations from '../translations/locales/ar.json';
import labZhHansTranslations from '../translations/locales/lab-zh-Hans.json';
import zhCNTranslations from '../translations/locales/zh-CN.json';

// Brand only static translation resources, never interpolated user names or report text.
const aztexCopy=(copy:Record<string,string>)=>Object.fromEntries(Object.entries(copy).map(([key,value])=>[key,value.replace(/\bTeXlyre\b/g,'Aztex').replace(/\bVocalDive(?: Lab)?\b/g,'Aztex')]));

i18next.use(initReactI18next).init({
	resources: {
		'zh-Hant': { translation: aztexCopy({...zhHantTranslations,...labZhHantTranslations}) },
		en: {
			translation: aztexCopy(enTranslations),
		},
		de: {
			translation: aztexCopy(deTranslations),
		},
		it: {
			translation: aztexCopy(itTranslations),
		},
		es: {
			translation: aztexCopy(esTranslations),
		},
		ar: {
			translation: aztexCopy(arTranslations),
		},
		zh: {
			translation: aztexCopy({...zhCNTranslations,...labZhHansTranslations}),
		},
	},
	lng: 'en',
	fallbackLng: 'en',
	interpolation: {
		escapeValue: false,
	},
});

export const t = (
	key: string,
	options?: { count?: number; [key: string]: any },
): string => {
	return i18next.t(key, options) as string;
};

export default i18next;
