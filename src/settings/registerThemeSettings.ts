// src/settings/registerThemeSettings.ts
import { useEffect, useMemo, useRef, useState } from 'react';

import { t } from '@/i18n';
import { useSettings } from '../hooks/useSettings';
import { pluginRegistry } from '../plugins/PluginRegistry';
import { THEMES, chooseTheme, themeChoice } from '../services/themeChoice';

export function useRegisterThemeSettings(
	defaultThemeId = 'texlyre-compact-theme',
) {
	const { registerSetting, getSetting } = useSettings();
	const settingsRegisteredOnce = useRef(false);
	const [languageVersion, setLanguageVersion] = useState(0);

	useEffect(() => {
		const handleLanguageChange = () => {
			setLanguageVersion((prev) => prev + 1);
		};

		window.addEventListener('language-changed', handleLanguageChange);
		return () => {
			window.removeEventListener('language-changed', handleLanguageChange);
		};
	}, []);

	/* biome-ignore lint/correctness/useExhaustiveDependencies: Refresh translated setting labels when the language changes. */
	useEffect(() => {
		registerSetting({
			id: 'sidebar-header-overflow',
			category: t('Appearance'),
			subcategory: t('Layout'),
			type: 'checkbox',
			label: t('Collapse sidebar header buttons'),
			description: t(
				'Show buttons that do not fit in a three-dot menu instead of scrolling horizontally',
			),
			defaultValue: false,
		});
	}, [registerSetting, languageVersion]);

	/* biome-ignore lint/correctness/useExhaustiveDependencies: languageVersion is an intentional trigger; pluginRegistry.getThemes() returns translated names. */
	const availableThemes = useMemo(() => {
		return pluginRegistry.getThemes();
	}, [languageVersion]);

	const currentThemeId =
		(getSetting('theme-plugin')?.value as string) || defaultThemeId;

	const currentThemePlugin = useMemo(() => {
		if (availableThemes.length === 0) return null;
		return (
			availableThemes.find((theme) => theme.id === currentThemeId) ||
			availableThemes[0] ||
			null
		);
	}, [availableThemes, currentThemeId]);

	/* biome-ignore lint/correctness/useExhaustiveDependencies: languageVersion is an intentional trigger to re-register settings with translated labels. */
	useEffect(() => {
		if (availableThemes.length === 0) {
			return;
		}

		registerSetting({
			id: 'theme-plugin',
			category: t('Appearance'),
			subcategory: t('Theme'),
			type: 'select',
			label: t('Layout'),
			description: t('Select the theme layout to use for TeXlyre'),
			defaultValue: currentThemePlugin?.id || defaultThemeId,
			options: availableThemes.map((theme) => ({
				label: t(theme.name),
				value: theme.id,
			})),
		});

		settingsRegisteredOnce.current = true;
	}, [
		availableThemes,
		currentThemePlugin,
		defaultThemeId,
		registerSetting,
		languageVersion,
	]);

	/* biome-ignore lint/correctness/useExhaustiveDependencies: languageVersion is an intentional trigger to re-register settings with translated labels. */
	useEffect(() => {
		registerSetting({
			id: 'theme-variant',
			category: t('Appearance'),
			subcategory: t('Theme'),
			type: 'select',
			label: t('Theme'),
			description: t('Applies to the home page and the editor on this device'),
			value: themeChoice(),
			defaultValue: 'light',
			options: THEMES.map((theme) => ({
				label: t(theme.name),
				value: theme.id,
			})),
			liveUpdate: true,
			onChange: chooseTheme,
		});
	}, [registerSetting, languageVersion]);
}
