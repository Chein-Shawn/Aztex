// texlyre.config.ts
import type { TexlyreConfig } from '@/types/texlyre';

const config: TexlyreConfig = {
    title: 'Aztex',
    tagline: 'Private LaTeX reports, live collaboration and local compilation.',
    url: 'https://www.vocaldive.com',
    baseUrl: '/latex/',
    organizationName: 'Chein-Shawn',
    projectName: 'Aztex',
    favicon: './aztex-favicon.png',


    airgap: {
        allowedDomains: [
            'texlyre.github.io',
            'texlyre.org',
            'typst.org',
        ],
        allowedProtocols: [
            'https:',
            'http:',
            // Collaboration is blocked by airgap but allow ws anyway
            'wss:',
            'ws:',
        ],
    },

    pwa: {
        enabled: true,
        themeColor: {
            light: '#fafafa',
            dark: '#11191f',
            fallback: '#11191f',
        },
        manifest: './manifest.json',
        startUrl: './',
        backgroundColor: {
            light: '#fafafa',
            dark: '#11191f',
            fallback: '#11191f',
        },
        icons: [
            {
                src: './aztex-icon-192.png',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'any',
            },
            {
                src: './aztex-icon-512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'any',
            },
        ],
        display: 'standalone',
        // All of these are OPTIONAL; if omitted, the script will fall back
        // to title & tagline.
        name: 'Aztex',
        shortName: 'Aztex',
        // description: 'A local-first LaTeX & Typst collaborative web editor',
    },

    plugins: {
        collaborative_viewers: ['bibtex', 'milkdown'],
        viewers: ['bibtex', 'image', 'media', 'pdf', 'milkdown', 'drawio'],
        renderers: ['pdf', 'canvas'],
        loggers: ['latex_visualizer', 'typst_visualizer'],
        bibliography: ['zotero', 'openalex'], // 'jabref'
        lsp: [],
        backup: ['github', 'gitlab', 'forgejo', 'gitea'],
        themes: ['texlyre_slim', 'texlyre_wide', 'texlyre_compact', 'texlyre_mobile'],
    },

    // Overwrite priority is default < local < mobile for corresponding configs
    userdata: {
        version: 'vocaldive-lab-1',
        forceUpdate: {
            settings: ['sidebarHeaderOverflow', 'statusPageUrl', 'statusJsonUrl', 'themePlugin', 'fileSyncNotifications'],
            properties: [],
        },
        default: {
            settings: {
                language: 'zh-Hant',
                bibtexViewerAutoTidy: false,
                bibtexViewerTidyOptions: 'standard',
                canvasRendererAnnotations: true,
                canvasRendererEnable: true,
                canvasRendererInitialZoom: '100',
                canvasRendererTextSelection: true,
                collabAutoReconnect: true,
                collabAwarenessTimeout: 30,
                collabProviderType: 'webrtc',
                collabSignalingServers: 'wss://ywebrtc.texlyre.org',
                editorAutoSaveDelay: 1000,
                editorAutoSaveEnable: true,
                editorFontFamily: 'monospace',
                editorFontSize: 'lg',
                editorShowLineNumbers: true,
                editorSpellCheck: false,
                editorSyntaxHighlighting: true,
                editorThemeHighlights: 'auto',
                fileSyncAutoInterval: 10,
                fileSyncConflictResolution: 'prefer-latest',
                fileSyncEnable: true,
                fileSyncHoldTimeout: 30,
                fileSyncNotifications: 'all',
                fileSyncRequestTimeout: 60,
                fileSyncServerUrl: 'https://filepizza.texlyre.org',
                fileSysBackupAutoBackup: false,
                fileSysBackupEnable: true,
                fileTreeFilesystemDragDrop: true,
                fileTreeInternalDragDrop: true,
                imageViewerAutoCenter: true,
                imageViewerEnableFilters: true,
                imageViewerQuality: 'high',
                latexEngine: 'busytex-xetex',
                latexDefaultFormat: 'pdf',  // 'canvas-pdf'
                latexStoreCache: true,
                latexStoreWorkingDirectory: false,
                latexTexliveEndpoint: 'https://texlive.texlyre.org',
                latexBusytexEndpoint: 'https://texlive2026.texlyre.org',
                pdfRendererAnnotations: true,
                pdfRendererEnable: true,
                pdfRendererInitialZoom: '100',
                pdfRendererTextSelection: true,
                pdfViewerAutoScale: true,
                pdfViewerRenderingQuality: 'high',
                repositoryProxyUrl: 'https://proxy.texlyre.org/?url=',
                latexSourcemapEnable: true,
                sidebarHeaderOverflow: true,
                statusJsonUrl: 'https://raw.githubusercontent.com/TeXlyre/upptime/master/status.json',
                statusPageUrl: 'https://texlyre.org/upptime',
                templatesApiUrl: 'https://texlyre.github.io/texlyre-templates/api/templates.json',
                themePlugin: 'texlyre-compact-theme',
                themeVariant: 'light',
                typstAutoCompileOnOpen: false,
                typstDefaultFormat: 'canvas',
                typstSourcemapEnable: true,
            },
            properties: {
                global: {
                    latexOutputCollapsed: false,
                    latexOutputWidth: 700,
                    logVisualizerHeight: 600,
                    logVisualizerCollapsed: false,
                    pdfRendererZoom: 1,
                    pdfRendererScrollView: true,
                    canvasRendererZoom: 1,
                    canvasRendererScrollView: true,
                    sidebarCollapsed: false,
                    sidebarWidth: 270,
                    sourcemapShowFloatingButtons: true,
                    themeToggleLight: "atom_light",
                    themeToggleDark: "tomorrow_night_blue",
                    toolbarVisible: true,
                },
            },
            secrets: {},
            records: {},
        },
        mobile: {
            settings: {
                fileSysBackupEnable: false,
                themePlugin: 'texlyre-mobile-theme',
                imageViewerAutoCenter: true,
            },
            properties: {
                global: {
                    projectListViewMode: 'list',
                }
            }
        },
        local: {
            settings: {
                collabSignalingServers: 'wss://ywebrtc.texlyre.org',
                fileSyncServerUrl: 'https://filepizza.texlyre.org',
                latexBusytexEndpoint: 'https://texlive2026.texlyre.org',
                latexTexliveEndpoint: 'https://texlive.texlyre.org',
                statusJsonUrl: '',
                statusPageUrl: '',
                themeVariant: 'light',
            },
            properties: {
                global: {
                    pdfRendererScrollView: false,
                },
            },
        },
    },
};

export default config;
