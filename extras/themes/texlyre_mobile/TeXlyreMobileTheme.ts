// extras/themes/texlyre_mobile/TeXlyreMobileTheme.ts
import { t } from '@/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

import type {
	ThemeLayout,
	ThemePlugin,
	ThemeVariant,
	ThemeView,
} from '@/plugins/PluginInterface';
import {
	ProjectsIcon,
	ProjectsPlusIcon,
	FolderIcon,
	EditFileIcon,
	OutputIcon,
	ChatIcon,
} from '@/components/common/Icons';
import { THEMES, applyTheme } from '@/services/themeChoice';
import './styles/index.css';

const renderIcon = (IconComponent: React.FC<any>, props = {}) => {
	return renderToStaticMarkup(createElement(IconComponent, props));
};

const createTeXlyreMobileTheme = (): ThemePlugin => {
	let currentThemeId = 'light';
	let currentView: ThemeView = 'editor';
	const nav = document.createElement('div');
	nav.className = 'mobile-bottom-nav texlyre-mobile-nav';
	let mobileClickHandler: ((e: Event) => void) | null = null;
	let mobileViewRequestHandler: ((e: Event) => void) | null = null;
	let hashChangeHandler: (() => void) | null = null;
	let languageChangeHandler: (() => void) | null = null;
	let loginCheckInterval: NodeJS.Timeout | null = null;

	const layout: ThemeLayout = {
		id: 'texlyre-mobile',
		name: 'Aztex Mobile Theme',
		containerClass: 'texlyre-mobile',
		defaultFileExplorerWidth: 100,
		minFileExplorerWidth: 100,
		maxFileExplorerWidth: 100,
		stylesheetPath: './styles/layout.css',
		outlineControls: {
			preview: true,
			maximize: true,
			returnToEditorOnNavigate: true,
		},
	};

	const isProjectsView = () => {
		const hash = window.location.hash;
		return hash === '' || hash === '#';
	};

	const isLoggedIn = (): boolean => {
		return localStorage.getItem('texlyre-current-user') !== null;
	};

	const cleanupMobileNavigation = () => {
		const existingNav = document.querySelector('.mobile-bottom-nav');
		if (existingNav) {
			existingNav.remove();
		}

		document.body.className = document.body.className.replace(
			/mobile-view-\w+/g,
			'',
		);

		if (mobileClickHandler) {
			document.removeEventListener('click', mobileClickHandler);
			mobileClickHandler = null;
		}

		if (mobileViewRequestHandler) {
			document.removeEventListener(
				'texlyre-mobile-view-request',
				mobileViewRequestHandler,
			);
			mobileViewRequestHandler = null;
		}

		if (hashChangeHandler) {
			window.removeEventListener('hashchange', hashChangeHandler);
			window.removeEventListener('popstate', hashChangeHandler);
			hashChangeHandler = null;
		}

		if (languageChangeHandler) {
			window.removeEventListener('language-changed', languageChangeHandler);
			languageChangeHandler = null;
		}
	};

	const handleMobileNavigation = () => {
		if (!isLoggedIn()) {
			cleanupMobileNavigation();
			return;
		}

		const setupNav = () => {
			const existingNav = document.querySelector('.mobile-bottom-nav');
			if (existingNav) {
				existingNav.remove();
			}
			setupMobileNavigation();
		};

		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', setupNav);
		} else {
			setupNav();
		}

		if (hashChangeHandler) {
			window.removeEventListener('hashchange', hashChangeHandler);
			window.removeEventListener('popstate', hashChangeHandler);
			hashChangeHandler = null;
		}

		hashChangeHandler = () => {
			const existingNav = document.querySelector('.mobile-bottom-nav');
			if (existingNav) {
				existingNav.remove();
			}
			if (!isLoggedIn()) return;
			createMobileNavigation();

			if (isProjectsView()) {
				currentView = 'editor';
				updateMobileView('editor');
			} else {
				const savedView =
					localStorage.getItem('texlyre-mobile-view') || 'editor';
				currentView = savedView as typeof currentView;
				updateMobileView(currentView);
			}
		};

		window.addEventListener('hashchange', hashChangeHandler);
		window.addEventListener('popstate', hashChangeHandler);

		if (languageChangeHandler) {
			window.removeEventListener('language-changed', languageChangeHandler);
		}

		languageChangeHandler = () => {
			const existingNav = document.querySelector('.mobile-bottom-nav');
			if (existingNav) {
				existingNav.remove();
			}
			if (!isLoggedIn()) return;
			createMobileNavigation();
			updateMobileView(currentView);
		};

		window.addEventListener('language-changed', languageChangeHandler);

		if (mobileViewRequestHandler) {
			document.removeEventListener(
				'texlyre-mobile-view-request',
				mobileViewRequestHandler,
			);
		}

		mobileViewRequestHandler = (event: Event) => {
			const requestedView = (event as CustomEvent<{ view?: string }>).detail
				?.view;
			if (
				!['explorer', 'editor', 'output', 'chat'].includes(requestedView ?? '')
			)
				return;

			currentView = requestedView as typeof currentView;
			updateMobileView(currentView);
		};
		document.addEventListener(
			'texlyre-mobile-view-request',
			mobileViewRequestHandler,
		);
	};

	const setupMobileNavigation = () => {
		if (!document.querySelector('.mobile-bottom-nav')) {
			createMobileNavigation();
		}

		const handleViewChange = (view: string) => {
			currentView = view as typeof currentView;
			updateMobileView(view);

			setTimeout(() => {
				if (view === 'output') {
					const embed = document.querySelector('.pdf-viewer embed');
					if (embed) {
						(embed as HTMLElement).style.display = 'block';
						(embed as HTMLElement).style.width = '100%';
						(embed as HTMLElement).style.height = '100%';
					}
				}
			}, 50);
		};

		if (mobileClickHandler) {
			document.removeEventListener('click', mobileClickHandler);
		}

		mobileClickHandler = (e: Event) => {
			const target = e.target as HTMLElement;
			const navButton = target.closest('.mobile-nav-button');
			if (navButton) {
				const view = navButton.getAttribute('data-view');
				if (view) {
					handleViewChange(view);
				}
			}
		};

		document.addEventListener('click', mobileClickHandler);
	};

	const createMobileNavigation = () => {
		const existingNav = document.querySelector('.mobile-bottom-nav');
		if (existingNav) return;

		const nav = document.createElement('div');
		nav.className = 'mobile-bottom-nav';

		if (isProjectsView()) {
			nav.innerHTML = `
        <button class="mobile-nav-button ${currentView === 'explorer' ? 'active' : ''}" data-view="explorer">
            ${renderIcon(ProjectsPlusIcon)}
            <span>${t('Create Project')}</span>
        </button>
        <button class="mobile-nav-button ${currentView === 'editor' ? 'active' : ''}" data-view="editor">
            ${renderIcon(ProjectsIcon)}
            <span>${t('Projects')}</span>
        </button>
    `;
		} else {
			nav.innerHTML = `
        <button class="mobile-nav-button ${currentView === 'explorer' ? 'active' : ''}" data-view="explorer">
            ${renderIcon(FolderIcon)}
            <span>${t('Explorer')}</span>
        </button>
        <button class="mobile-nav-button ${currentView === 'editor' ? 'active' : ''}" data-view="editor">
            ${renderIcon(EditFileIcon)}
            <span>${t('Editor')}</span>
        </button>
        <button class="mobile-nav-button ${currentView === 'output' ? 'active' : ''}" data-view="output">
            ${renderIcon(OutputIcon)}
            <span>${t('Output')}</span>
        </button>
        <button class="mobile-nav-button ${currentView === 'chat' ? 'active' : ''}" data-view="chat">
            ${renderIcon(ChatIcon)}
            <span>${t('Chat')}</span>
        </button>
    `;
		}

		document.body.appendChild(nav);
	};

	const updateMobileView = (view: string) => {
		document.querySelectorAll('.mobile-nav-button').forEach((btn) => {
			btn.classList.toggle('active', btn.getAttribute('data-view') === view);
		});

		document.body.className = document.body.className.replace(
			/mobile-view-\w+/g,
			'',
		);
		document.body.classList.add(`mobile-view-${view}`);

		if (view === 'chat') {
			document.dispatchEvent(new CustomEvent('aztex-open-chat'));
		}

		localStorage.setItem('texlyre-mobile-view', view);
	};

	return {
		id: 'texlyre-mobile-theme',
		name: 'Aztex Mobile Theme',
		version: '1.0.0',
		type: 'theme',
		themes: THEMES,

		applyTheme(variantId: string): boolean {
			const theme = this.themes.find((t) => t.id === variantId);
			if (!theme || variantId === 'system') return false;

			currentThemeId = variantId;
			applyTheme(variantId);
			document.documentElement.setAttribute(
				'data-theme-plugin',
				'texlyre-mobile',
			);

			if (isLoggedIn()) {
				handleMobileNavigation();

				if (isProjectsView()) {
					currentView = 'editor';
					updateMobileView('editor');
				} else {
					const savedView = localStorage.getItem('texlyre-mobile-view');
					if (savedView) {
						currentView = savedView as typeof currentView;
						updateMobileView(savedView);
					}
				}
			} else {
				cleanupMobileNavigation();
				if (loginCheckInterval) {
					clearInterval(loginCheckInterval);
				}
				loginCheckInterval = setInterval(() => {
					if (isLoggedIn()) {
						if (loginCheckInterval) {
							clearInterval(loginCheckInterval);
							loginCheckInterval = null;
						}
						handleMobileNavigation();
					}
				}, 500);
			}

			return true;
		},

		getThemeVariants(): ThemeVariant[] {
			return this.themes;
		},

		getCurrentTheme(): ThemeVariant {
			return this.themes.find((t) => t.id === currentThemeId) || this.themes[0];
		},

		getLayout(): ThemeLayout {
			return layout;
		},

		applyLayout(): void {
			document.documentElement.setAttribute('data-layout', layout.id);
			if (isLoggedIn()) {
				handleMobileNavigation();
			}
		},

		requestView(view: ThemeView): void {
			currentView = view;
			updateMobileView(view);
		},

		cleanup(): void {
			cleanupMobileNavigation();
			if (loginCheckInterval) {
				clearInterval(loginCheckInterval);
				loginCheckInterval = null;
			}
		},
	};
};

const teXlyreMobileTheme = createTeXlyreMobileTheme();

const observer = new MutationObserver((mutations) => {
	mutations.forEach((mutation) => {
		if (
			mutation.type === 'attributes' &&
			mutation.attributeName === 'data-theme-plugin'
		) {
			const currentPlugin =
				document.documentElement.getAttribute('data-theme-plugin');
			if (currentPlugin !== 'texlyre-mobile' && teXlyreMobileTheme.cleanup) {
				teXlyreMobileTheme.cleanup();
			}
		}
	});
});

observer.observe(document.documentElement, {
	attributes: true,
	attributeFilter: ['data-theme-plugin'],
});

export default teXlyreMobileTheme;
