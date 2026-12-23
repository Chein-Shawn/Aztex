// src/contexts/LaTeXContext.tsx
import type React from 'react';
import {
	type ReactNode,
	createContext,
	useEffect,
	useCallback,
	useRef,
	useState,
} from 'react';

import { t } from '@/i18n';
import { createNamedLogger } from '@/logging';
import { useFileTree } from '../hooks/useFileTree';
import { useSettings } from '../hooks/useSettings';
import { latexService } from '../services/LaTeXService';
import type {
	LaTeXContextType,
	LaTeXOutputFormat,
	LaTeXEngine,
} from '../types/latex';
import { LATEX_ENGINES } from '../types/latex';
import {
	parseUrlFragments,
	replaceHash,
	getProjectName,
} from '../utils/urlUtils';
import { countTexErrors } from '../utils/texErrors';
import { popoutViewerService } from '../services/PopoutViewerService';
import { compileResultService } from '../services/CompileResultService';
import { fileStoreService } from '../services/FileStoreService';
import { filePathCacheService } from '../services/FilePathCacheService';
import { readLastPdf } from '../services/LastPdfService';
import { latexSourceMapService } from '../services/LaTeXSourceMapService';

const moduleLog = createNamedLogger('LaTeXContext');

export const LaTeXContext = createContext<LaTeXContextType | null>(null);

interface LaTeXProviderProps {
	children: ReactNode;
}

export const LaTeXProvider: React.FC<LaTeXProviderProps> = ({ children }) => {
	const { fileTree } = useFileTree();
	const { getSetting } = useSettings();
	const [isCompiling, setIsCompiling] = useState<boolean>(false);
	const [isInitializing, setIsInitializing] = useState(false);
	const [isExporting, setIsExporting] = useState(false);
	const [hasAutoCompiled, setHasAutoCompiled] = useState(false);
	const [compileError, setCompileError] = useState<string | null>(null);
	const [compiledPdf, setCompiledPdf] = useState<Uint8Array | null>(null);
	const [compiledCanvas, setCompiledCanvas] = useState<Uint8Array | null>(null);
	const [compileLog, setCompileLog] = useState<string>('');
	const [texErrors, setTexErrors] = useState(0);
	const [currentView, setCurrentView] = useState<'log' | 'output'>('log');
	const [logIndicator, setLogIndicator] = useState<
		'idle' | 'warn' | 'success' | 'error'
	>('idle');
	const [activeCompiler, setActiveCompiler] = useState<string | null>(null);
	// A PDF from an earlier visit, shown until this visit's compile confirms or replaces it.
	const [restored, setRestored] = useState(false);
	const shownPdfRef = useRef<Uint8Array | null>(null);
	shownPdfRef.current = compiledPdf;
	const restoredProjectRef = useRef<string | null>(null);
	const showLastPdfRef = useRef<(() => void) | null>(null);
	const compileInProgressRef = useRef(false);
	const requestRef = useRef(0);
  useEffect(()=>()=>{requestRef.current++;compileInProgressRef.current=false;latexService.stopCompilation();},[]);

	useEffect(() => {
		const project = fileStoreService.getCurrentProjectId() || null;
		if (!project || !fileTree.length || restoredProjectRef.current === project) return;
		restoredProjectRef.current = project;
		setCompiledPdf(null);
		setRestored(false);
		latexSourceMapService.clear();
		const show = () => void readLastPdf().then((last) => {
			if (!last || shownPdfRef.current || fileStoreService.getCurrentProjectId() !== project) return;
			setCompiledPdf(last.content);
			setRestored(true);
			setCurrentView('output');
			setActiveCompiler('latex');
			filePathCacheService.setMainFilePath(last.main);
			if (last.positions?.length) latexSourceMapService.loadFromBytes(last.positions);
		});
		showLastPdfRef.current = show;
		show();
	}, [fileTree]);
	useEffect(() => {
		// On a new computer the last PDF arrives from the GitHub backup a moment later.
		const arrived = () => showLastPdfRef.current?.();
		document.addEventListener('aztex-last-pdf-ready', arrived);
		return () => document.removeEventListener('aztex-last-pdf-ready', arrived);
	}, []);

	const latexEngine =
		(getSetting('latex-engine')?.value as LaTeXEngine) ?? 'pdftex';
	const currentFormat =
		(getSetting('latex-default-format')?.value as LaTeXOutputFormat) ?? 'pdf';
	const texliveEndpoint =
		(getSetting('latex-texlive-endpoint')?.value as string) ??
		'http://texlive.localhost:8082';
	const storeCache =
		(getSetting('latex-store-cache')?.value as boolean) ?? true;
	const storeWorkingDirectory =
		(getSetting('latex-store-working-directory')?.value as boolean) ?? false;
	const busyTeXEndpoint =
		(getSetting('latex-busytex-endpoint')?.value as string) ??
		'http://texlive2026.localhost:8082';
	const busyTeXBundles =
		(getSetting('latex-busytex-bundles')?.value as string) ?? 'recommended';

	useEffect(() => {
		const handleCompilerActive = (event: CustomEvent) => {
			setActiveCompiler(event.detail.type);
		};
		document.addEventListener(
			'compiler-active',
			handleCompilerActive as EventListener,
		);
		return () => {
			document.removeEventListener(
				'compiler-active',
				handleCompilerActive as EventListener,
			);
		};
	}, []);

	useEffect(() => {
		latexService.setTexliveEndpoint(texliveEndpoint);
		latexService.setStoreCache(storeCache);
		latexService.setStoreWorkingDirectory(storeWorkingDirectory);
		latexService.setBusyTeXEndpoint(busyTeXEndpoint);
		latexService.setBusyTeXBundles(busyTeXBundles.split(',').filter(Boolean));
	}, [
		texliveEndpoint,
		storeCache,
		storeWorkingDirectory,
		busyTeXEndpoint,
		busyTeXBundles,
	]);

	const compileDocument = async (
		mainFileName: string,
		format: LaTeXOutputFormat = currentFormat,
		automatic=false,
	): Promise<void> => {
		if (compileInProgressRef.current) return;

		const requestId = ++requestRef.current;
		const startedAt = Date.now();
		compileInProgressRef.current = true;

		setIsCompiling(true);
		document.dispatchEvent(new CustomEvent('aztex-compile-start'));
		setCompileError(null);
		setActiveCompiler('latex');

		// setCompiledPdf(null);
		setCompiledCanvas(null);

		try {
			const result = await latexService.compileLaTeX(
				mainFileName,
				fileTree,
				format,
				automatic,
			);

			if (requestId !== requestRef.current) return;

			setCompileLog(result.log);
			const errors = result.errors ?? countTexErrors(result.log);
			setTexErrors(errors);
			compileResultService.publish({
				status: result.status,
				errors,
				engine: result.engine,
				mainFile: mainFileName,
				attempts: result.attempts,
				log: result.log,
				logType: 'latex',
				startedAt,
				pdf: result.pdf,
			});
			if (result.status === 0 && result.pdf) {
				switch (format) {
					case 'pdf': {
						setRestored(false);
						if(!result.unchanged||shownPdfRef.current?.length!==result.pdf.length)setCompiledPdf(result.pdf);
						setCurrentView('output');
						setLogIndicator(errors ? 'warn' : 'success');
						const fileName =
							mainFileName
								.split('/')
								.pop()
								?.replace(/\.(tex|ltx|latex)$/i, '.pdf') || 'output.pdf';
						popoutViewerService.sendContent({
							kind: 'pdf',
							content: result.pdf,
							mimeType: 'application/pdf',
							fileName,
							projectName: getProjectName(t('LaTeX Project')),
						});
						break;
					}
					case 'canvas-pdf': {
						setCompiledCanvas(result.pdf);
						setCurrentView('output');
						setLogIndicator(errors ? 'warn' : 'success');
						const canvasFileName =
							mainFileName
								.split('/')
								.pop()
								?.replace(/\.(tex|ltx|latex)$/i, '.pdf') || 'output.pdf';
						popoutViewerService.sendContent({
							kind: 'canvas-pdf',
							content: result.pdf,
							mimeType: 'application/pdf',
							fileName: canvasFileName,
							projectName: getProjectName(t('LaTeX Project')),
						});
						break;
					}
				}
			} else {
				setCompileError(
					t('Compilation failed. Check the log in the main window.'),
				);
				if (format === 'pdf') setCurrentView('log');
				setLogIndicator('error');
				popoutViewerService.sendCompileResult(result.status, result.log);
			}
		} catch (error) {
			if (requestId !== requestRef.current) return;

			setCompileError(
				error instanceof Error ? error.message : t('Unknown error'),
			);
			setCurrentView('log');
			setLogIndicator('error');

			compileResultService.publish({
				status: -1,
				log: error instanceof Error ? error.message : t('Unknown error'),
				logType: 'latex',
				startedAt,
			});
			popoutViewerService.sendCompileResult(
				-1,
				error instanceof Error ? error.message : t('Unknown error'),
			);
		} finally {
			if (requestId === requestRef.current) {
				setIsCompiling(false);
				setIsInitializing(false);
				compileInProgressRef.current = false;
			}
		}
	};

	const handleSetLatexEngine = useCallback(
		async (_engine: LaTeXEngine): Promise<void> => {
			// NOTE (fabawi): no-op since engine is now driven by project properties with global setting fallback.
		},
		[],
	);

	const triggerAutoCompile = useCallback(() => {
		const hashUrl = window.location.hash.substring(1);
		const fragments = parseUrlFragments(hashUrl);
		const engine = fragments.compile as LaTeXEngine;
		const isLatexEngine = LATEX_ENGINES.includes(engine);

		if (isLatexEngine) {
			const cleanUrl = hashUrl.replace(/&compile:[^&]*/, '');
			replaceHash(cleanUrl);
			document.dispatchEvent(
				new CustomEvent('trigger-compile-with-engine', { detail: { engine } }),
			);
			setHasAutoCompiled(true);
			return;
		}

		const autoCompileEnabled =
			(getSetting('latex-auto-compile-on-open')?.value as boolean) ?? false;
		if (autoCompileEnabled && !hasAutoCompiled) {
			document.dispatchEvent(new CustomEvent('trigger-compile'));
			setHasAutoCompiled(true);
		}
	}, [getSetting, hasAutoCompiled]);

	const stopCompilation = () => {
		if (!isCompiling && !compileInProgressRef.current) return;

		requestRef.current += 1;
		compileInProgressRef.current = false;

		latexService.stopCompilation();
		latexService.dismissCurrentNotification();

		setIsCompiling(false);
		setIsInitializing(false);
		setCompileError(t('Compilation stopped by user'));
	};

	const exportDocument = async (
		mainFileName: string,
		options: {
			engine?: LaTeXEngine;
			format?: 'pdf' | 'dvi';
			includeLog?: boolean;
			includeDvi?: boolean;
			includeBbl?: boolean;
			includeWorkDir?: boolean;
		} = {},
	): Promise<void> => {
		try {
			await latexService.exportDocument(mainFileName, fileTree, options);
		} finally {
			setIsExporting(false);
		}
	};

	const toggleOutputView = () => {
		setCurrentView(currentView === 'log' ? 'output' : 'log');
	};

	const clearCache = async (): Promise<void> => {
		try {
			await latexService.clearCacheDirectories();
		} catch (error) {
			moduleLog.error('Failed to clear cache:', error);
			setCompileError('Failed to clear cache');
		}
	};

	const compileWithClearCache = async (
		mainFileName: string,
		format: LaTeXOutputFormat = currentFormat,
		automatic=false,
	): Promise<void> => {
		if (compileInProgressRef.current) return;

		const requestId = ++requestRef.current;
		const startedAt = Date.now();
		compileInProgressRef.current = true;

		setIsCompiling(true);
		document.dispatchEvent(new CustomEvent('aztex-compile-start'));
		setCompileError(null);
		setActiveCompiler('latex');

		setCompiledPdf(null);
		setCompiledCanvas(null);

		try {
			await latexService.clearCacheDirectories();
			if (requestId !== requestRef.current) return;

			const result = await latexService.compileLaTeX(
				mainFileName,
				fileTree,
				format,
				automatic,
			);

			if (requestId !== requestRef.current) return;

			setCompileLog(result.log);
			const errors = result.errors ?? countTexErrors(result.log);
			setTexErrors(errors);
			compileResultService.publish({
				status: result.status,
				errors,
				engine: result.engine,
				mainFile: mainFileName,
				attempts: result.attempts,
				log: result.log,
				logType: 'latex',
				startedAt,
				pdf: result.pdf,
			});
			if (result.status === 0 && result.pdf) {
				switch (format) {
					case 'pdf': {
						setRestored(false);
						if(!result.unchanged||shownPdfRef.current?.length!==result.pdf.length)setCompiledPdf(result.pdf);
						setCurrentView('output');
						setLogIndicator(errors ? 'warn' : 'success');
						const fileName =
							mainFileName
								.split('/')
								.pop()
								?.replace(/\.(tex|ltx|latex)$/i, '.pdf') || 'output.pdf';
						popoutViewerService.sendContent({
							kind: 'pdf',
							content: result.pdf,
							mimeType: 'application/pdf',
							fileName,
							projectName: getProjectName(t('LaTeX Project')),
						});
						break;
					}
					case 'canvas-pdf': {
						setCompiledCanvas(result.pdf);
						setCurrentView('output');
						setLogIndicator(errors ? 'warn' : 'success');
						const canvasFileName =
							mainFileName
								.split('/')
								.pop()
								?.replace(/\.(tex|ltx|latex)$/i, '.pdf') || 'output.pdf';
						popoutViewerService.sendContent({
							kind: 'canvas-pdf',
							content: result.pdf,
							mimeType: 'application/pdf',
							fileName: canvasFileName,
							projectName: getProjectName(t('LaTeX Project')),
						});
						break;
					}
				}
			} else {
				setCompileError(
					t('Compilation failed. Check the log in the main window.'),
				);
				if (format === 'pdf') setCurrentView('log');
				setLogIndicator('error');
				popoutViewerService.sendCompileResult(result.status, result.log);
			}
		} catch (error) {
			if (requestId !== requestRef.current) return;

			setCompileError(
				error instanceof Error ? error.message : t('Unknown error'),
			);
			setCurrentView('log');
			setLogIndicator('error');

			compileResultService.publish({
				status: -1,
				log: error instanceof Error ? error.message : t('Unknown error'),
				logType: 'latex',
				startedAt,
			});
			popoutViewerService.sendCompileResult(
				-1,
				error instanceof Error ? error.message : t('Unknown error'),
			);
		} finally {
			if (requestId === requestRef.current) {
				setIsCompiling(false);
				setIsInitializing(false);
				compileInProgressRef.current = false;
			}
		}
	};

	return (
		<LaTeXContext.Provider
			value={{
				isCompiling,
				isInitializing,
				setIsInitializing,
				isExporting,
				setIsExporting,
				compileError,
				compiledPdf,
				restored,
				compiledCanvas,
				compileLog,
				currentFormat,
				compileDocument,
				stopCompilation,
				toggleOutputView,
				currentView,
				logIndicator,
				texErrors,
				latexEngine,
				setLatexEngine: handleSetLatexEngine,
				clearCache,
				compileWithClearCache,
				triggerAutoCompile,
				activeCompiler,
				exportDocument,
			}}
		>
			{children}
		</LaTeXContext.Provider>
	);
};
