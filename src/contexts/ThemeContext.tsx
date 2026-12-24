// src/contexts/ThemeContext.tsx
import type React from 'react';
import {
	type ReactNode,
	createContext,
	useCallback,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';

import { useSettings } from '../hooks/useSettings';
import type { ThemeLayout, ThemePlugin } from '../plugins/PluginInterface';
import { pluginRegistry } from '../plugins/PluginRegistry';
import {
	THEMES,
	applyTheme,
	chooseTheme,
	shownTheme,
	subscribeTheme,
	themeChoice,
} from '../services/themeChoice';

interface ThemeContextType {
	currentThemePlugin: ThemePlugin | null;
	currentVariant: string;
	resolvedVariant: string | null;
	currentLayout: ThemeLayout | null;
	setTheme: (pluginId: string) => void;
	setVariant: (variantId: string) => void;
	availableThemes: ThemePlugin[];
	isCurrentVariantDark: boolean;
}

export const ThemeContext = createContext<ThemeContextType>({
	currentThemePlugin: null,
	currentVariant: 'light',
	resolvedVariant: 'light',
	currentLayout: null,
	setTheme: () => {},
	setVariant: () => {},
	availableThemes: [],
	isCurrentVariantDark: false,
});

interface ThemeProviderProps {
	children: ReactNode;
	defaultThemeId?: string;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
	children,
	defaultThemeId = 'texlyre-compact-theme',
}) => {
	const [availableThemes, setAvailableThemes] = useState<ThemePlugin[]>([]);
	const { getSetting, updateSetting } = useSettings();
	const currentVariant = useSyncExternalStore(subscribeTheme, themeChoice);
	const resolvedVariant = useSyncExternalStore(subscribeTheme, shownTheme);

	useEffect(() => {
		setAvailableThemes(pluginRegistry.getThemes());
	}, []);

	const currentThemeId =
		(getSetting('theme-plugin')?.value as string) || defaultThemeId;

	const currentThemePlugin = useMemo(
		() =>
			availableThemes.find((theme) => theme.id === currentThemeId) ||
			availableThemes.find((theme) => theme.id === defaultThemeId) ||
			availableThemes[0] ||
			null,
		[availableThemes, currentThemeId, defaultThemeId],
	);

	const currentLayout = useMemo(() => {
		return currentThemePlugin?.getLayout() || null;
	}, [currentThemePlugin]);

	useEffect(() => {
		if (!currentThemePlugin || !resolvedVariant) return;

		document.documentElement.removeAttribute('data-layout');
		applyTheme(resolvedVariant);
		currentThemePlugin.applyTheme(resolvedVariant);
		currentThemePlugin.applyLayout();
	}, [currentThemePlugin, resolvedVariant]);

	const setTheme = useCallback(
		(pluginId: string) => {
			updateSetting('theme-plugin', pluginId);
		},
		[updateSetting],
	);

	const isCurrentVariantDark =
		THEMES.find((theme) => theme.id === resolvedVariant)?.isDark ?? false;

	return (
		<ThemeContext.Provider
			value={{
				currentThemePlugin,
				currentVariant,
				resolvedVariant,
				currentLayout,
				setTheme,
				setVariant: chooseTheme,
				availableThemes,
				isCurrentVariantDark,
			}}
		>
			{children}
		</ThemeContext.Provider>
	);
};
