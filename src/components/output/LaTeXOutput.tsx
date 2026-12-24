// src/components/output/LaTeXOutput.tsx
import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';

import { t } from '@/i18n';
import { createNamedLogger } from '@/logging';
import { fileStoreService } from '../../services/FileStoreService';
import { filePathCacheService } from '../../services/FilePathCacheService';
import { useFileTree } from '../../hooks/useFileTree';
import { useLaTeX } from '../../hooks/useLaTeX';
import { useWheelScroll } from '../../hooks/useWheelScroll';
import { useSourceMap } from '../../hooks/useSourceMap';
import { useProperties } from '../../hooks/useProperties';
import { useSettings } from '../../hooks/useSettings';
import { pluginRegistry } from '../../plugins/PluginRegistry';
import type { RendererController } from '../../plugins/PluginInterface';
import type { LaTeXOutputFormat } from '../../types/latex';
import type { SourceMapClickMode } from '../../types/sourceMap';
import type { FileNode } from '../../types/files';
import ResizablePanel from '../common/ResizablePanel';
import WorkspaceMenu from '../common/WorkspaceMenu';
import FirstPdf from './FirstPdf';
import LivePreviewBadge from './LivePreviewBadge';
import SourceMapFloatingButton from './SourceMapFloatingButton';
import {
	isLatexFile,
	isLatexMainFile,
	isTemporaryFile,
	toArrayBuffer,
} from '../../utils/fileUtils';
import { livePreviewService } from '../../services/LivePreviewService';
import { compileResultService } from '../../services/CompileResultService';
import { gotoEditor } from '../../utils/editorNavigator';
import type { ClickedText } from '../../utils/sourceTextMatch';

const moduleLog = createNamedLogger('LaTeXOutput');

interface LaTeXOutputProps {
	className?: string;
	selectedDocId?: string | null;
	documents?: Array<{ id: string; name: string }>;
	onNavigateToLinkedFile?: () => void;
	onExpandLatexOutput?: () => void;
	linkedFileInfo?: {
		fileName?: string;
		filePath?: string;
		fileId?: string;
	} | null;
}

const LaTeXOutput: React.FC<LaTeXOutputProps> = ({
	className = '',
	selectedDocId,
	documents,
	onNavigateToLinkedFile,
	onExpandLatexOutput,
	linkedFileInfo,
}) => {
	const {
		compileLog,
		compiledPdf,
		restored,
		compiledCanvas,
		currentView,
		texErrors,
		toggleOutputView,
		logIndicator,
		currentFormat,
		compileDocument,
		isCompiling,
	} = useLaTeX();

	const { selectedFileId, getFile, fileTree } = useFileTree();

	const {
		reverseSync,
		currentHighlight,
		isAvailable: sourceMapAvailable,
		reverseClickEnabled,
		reverseClickMode,
	} = useSourceMap();

	const { getSetting } = useSettings();
	const { getProperty, setProperty, registerProperty } = useProperties();
	const propertiesRegistered = useRef(false);
	const outputTabsRef = useWheelScroll<HTMLDivElement>();

	const projectId = fileStoreService.getCurrentProjectId() || undefined;

	const [visualizerHeight, setVisualizerHeight] = useState(300);
	const [visualizerCollapsed, setVisualizerCollapsed] = useState(false);
	const [autoMainFile, setAutoMainFile] = useState<string | undefined>();

	const settingFormat =
		(getSetting('latex-default-format')?.value as LaTeXOutputFormat) ?? 'pdf';

	const propMainFile = getProperty('latex-main-file', {
		scope: 'project',
		projectId,
	}) as string | undefined;
	const propFormat = getProperty('latex-output-format', {
		scope: 'project',
		projectId,
	}) as LaTeXOutputFormat | undefined;

	const effectiveMainFile = propMainFile || autoMainFile;
	const effectiveFormat = propFormat || currentFormat || settingFormat;

	const useEnhancedRenderer = getSetting('pdf-renderer-enable')?.value ?? true;
	const loggerPlugin = pluginRegistry.getLoggerForType('latex');
	const pdfRendererPlugin = pluginRegistry.getRendererForOutput('pdf');
	const canvasControllerRef = useRef<RendererController | null>(null);
	const pdfControllerRef = useRef<RendererController | null>(null);

	const clickCountRef = useRef(0);
	const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const indicatorColor = {
		idle: '#777',
		success: '#28a745',
		warn: '#ffc107',
		error: '#dc3545',
	}[logIndicator ?? 'idle'];

	useEffect(() => {
		if (propertiesRegistered.current) return;
		propertiesRegistered.current = true;

		registerProperty({
			id: 'log-visualizer-height',
			category: 'UI',
			subcategory: 'Layout',
			defaultValue: 300,
		});

		registerProperty({
			id: 'log-visualizer-collapsed',
			category: 'UI',
			subcategory: 'Layout',
			defaultValue: false,
		});

		registerProperty({
			id: 'latex-main-file',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: undefined,
		});

		registerProperty({
			id: 'latex-output-format',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: 'pdf',
		});
	}, [registerProperty]);

	useEffect(() => {
		const findTexFiles = (nodes: FileNode[]): string[] => {
			const texFiles: string[] = [];

			for (const node of nodes) {
				if (
					node.type === 'file' &&
					isLatexMainFile(node.path) &&
					!isTemporaryFile(node.path)
				) {
					texFiles.push(node.path);
				}

				if (node.children) {
					texFiles.push(...findTexFiles(node.children));
				}
			}

			return texFiles;
		};

		const allTexFiles = findTexFiles(fileTree);

		const findMainFile = async () => {
			if (
				selectedDocId &&
				linkedFileInfo?.filePath &&
				isLatexMainFile(linkedFileInfo.filePath)
			) {
				setAutoMainFile(linkedFileInfo.filePath);
				return;
			}

			if (selectedFileId) {
				const file = await getFile(selectedFileId);
				if (file && isLatexMainFile(file.path)) {
					setAutoMainFile(file.path);
					return;
				}
			}

			if (autoMainFile && allTexFiles.includes(autoMainFile)) {
				return;
			}

			setAutoMainFile(allTexFiles[0]);
		};

		findMainFile();
	}, [
		fileTree,
		selectedFileId,
		selectedDocId,
		linkedFileInfo,
		getFile,
		autoMainFile,
	]);

	useEffect(() => {
		const storedHeight = getProperty('log-visualizer-height');
		const storedCollapsed = getProperty('log-visualizer-collapsed');

		if (storedHeight !== undefined) {
			setVisualizerHeight(Number(storedHeight));
		}

		if (storedCollapsed !== undefined) {
			setVisualizerCollapsed(Boolean(storedCollapsed));
		}
	}, [getProperty]);

	useEffect(() => {
		if (canvasControllerRef.current?.setHighlight) {
			canvasControllerRef.current.setHighlight(currentHighlight);
		}

		if (pdfControllerRef.current?.setHighlight) {
			pdfControllerRef.current.setHighlight(currentHighlight);
		}
	}, [currentHighlight]);

	useEffect(
		() =>
			livePreviewService.onPages((pages) =>
				pdfControllerRef.current?.showLive?.(pages),
			),
		[],
	);

	const handleVisualizerResize = (height: number) => {
		setVisualizerHeight(height);
		setProperty('log-visualizer-height', height);
	};

	const handleVisualizerCollapse = (collapsed: boolean) => {
		setVisualizerCollapsed(collapsed);
		setProperty('log-visualizer-collapsed', collapsed);
	};

	const handleLineClick = async (line: number, filePath?: string) => {
		try {
			if (filePath) {
				const targetFile = await filePathCacheService.findFileByPath(
					effectiveMainFile ?? '',
					filePath,
				);
				if (!targetFile) {
					moduleLog.warn(`Diagnostic file not found: ${filePath}`);
					return;
				}

				const target = targetFile.documentId
					? { kind: 'document' as const, documentId: targetFile.documentId }
					: { kind: 'file' as const, fileId: targetFile.id };
				const isCurrent = targetFile.documentId
					? selectedDocId === targetFile.documentId
					: selectedFileId === targetFile.id;

				if (isCurrent) {
					gotoEditor(target, { line });
				} else {
					gotoEditor(target, { line }, { waitForReady: true });
					document.dispatchEvent(
						new CustomEvent('navigate-to-compiled-file', {
							detail: { filePath: targetFile.path },
						}),
					);
				}
				return;
			}

			if (!selectedFileId) return;
			const file = await getFile(selectedFileId);
			if (!file || !isLatexFile(file.path)) return;
			gotoEditor({ kind: 'file', fileId: selectedFileId }, { line });
		} catch (error) {
			moduleLog.error('Error handling line click:', error);
		}
	};

	const handleSavePdf = useCallback(
		(fileName: string) => {
			if (!compiledPdf) return;

			const blob = new Blob([toArrayBuffer(compiledPdf)], {
				type: 'application/pdf',
			});

			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');

			a.href = url;
			a.download = fileName;

			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);

			URL.revokeObjectURL(url);
		},
		[compiledPdf],
	);

	// The preview may be ahead of the last full compile, and only that one is exact.
	// When nothing changed since, the compile answers at once with the same PDF.
	const handleDownloadPdf = useCallback((fileName: string) => {
		const since = Date.now();
		const stop = compileResultService.subscribe((outcome) => {
			if (outcome.logType !== 'latex' || outcome.startedAt < since) return;
			stop();
			if (outcome.status !== 0 || !outcome.pdf) return;
			const url = URL.createObjectURL(
				new Blob([toArrayBuffer(outcome.pdf)], { type: 'application/pdf' }),
			);
			const link = document.createElement('a');
			link.href = url;
			link.download =
				(outcome.mainFile?.split('/').pop() ?? fileName).replace(/\.[^.]+$/, '') +
				'.pdf';
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		});
		document.dispatchEvent(
			new CustomEvent('trigger-compile', { detail: { queue: true } }),
		);
	}, []);

	const resolveCompileTarget = useCallback(async (): Promise<
		string | undefined
	> => {
		if (effectiveMainFile) {
			return effectiveMainFile;
		}

		if (
			selectedDocId &&
			linkedFileInfo?.filePath &&
			isLatexMainFile(linkedFileInfo.filePath)
		) {
			return linkedFileInfo.filePath;
		}

		if (selectedFileId) {
			const file = await getFile(selectedFileId);

			if (file && isLatexMainFile(file.path)) {
				return file.path;
			}
		}

		return undefined;
	}, [
		effectiveMainFile,
		selectedDocId,
		linkedFileInfo,
		selectedFileId,
		getFile,
	]);

	const handleTabSwitch = useCallback(
		async (format: LaTeXOutputFormat) => {
			if (effectiveFormat === format) return;

			setProperty('latex-output-format', format, {
				scope: 'project',
				projectId,
			});

			const mainFile = await resolveCompileTarget();

			if (mainFile) {
				await compileDocument(mainFile, format);
			}
		},
		[
			effectiveFormat,
			setProperty,
			projectId,
			resolveCompileTarget,
			compileDocument,
		],
	);

	const handleLocationClick = useCallback(
		(page: number, x: number, y: number, clicked?: ClickedText) => {
			if (!reverseClickEnabled) return;

			clickCountRef.current++;

			if (clickTimerRef.current) {
				clearTimeout(clickTimerRef.current);
			}

			clickTimerRef.current = setTimeout(() => {
				const required: Record<SourceMapClickMode, number> = {
					double: 2,
					triple: 3,
				};

				if (clickCountRef.current >= required[reverseClickMode]) {
					reverseSync(page, x, y, clicked);
				}

				clickCountRef.current = 0;
			}, 300);
		},
		[reverseClickEnabled, reverseClickMode, reverseSync],
	);

	useEffect(() => {
		return () => {
			if (clickTimerRef.current) {
				clearTimeout(clickTimerRef.current);
			}
		};
	}, []);

	const outputViewerContent = useMemo(() => {
		if (effectiveFormat === 'pdf' && compiledPdf) {
			return (
				<div className='pdf-viewer'>
					{pdfRendererPlugin && useEnhancedRenderer ? (
						React.createElement(pdfRendererPlugin.renderOutput, {
							content: toArrayBuffer(compiledPdf.buffer),
							mimeType: 'application/pdf',
							fileName: 'output.pdf',
							onSave: handleSavePdf,
							onDownload: handleDownloadPdf,
							onVisiblePages: (pages: number[]) => livePreviewService.see(pages),
							onLocationClick: handleLocationClick,
							controllerRef: (controller: RendererController | null) => {
								pdfControllerRef.current = controller;
							},
						})
					) : (
						<embed
							src={URL.createObjectURL(
								new Blob([toArrayBuffer(compiledPdf)], {
									type: 'application/pdf',
								}),
							)}
							type='application/pdf'
							style={{ width: '100%', height: '100%' }}
						/>
					)}
				</div>
			);
		}

		if (effectiveFormat === 'canvas-pdf') {
			const canvasRenderer = pluginRegistry.getRendererForOutput(
				'canvas',
				'canvas-renderer',
			);

			return (
				<div className='canvas-viewer'>
					{canvasRenderer ? (
						React.createElement(canvasRenderer.renderOutput, {
							content: compiledCanvas || new ArrayBuffer(0),
							mimeType: 'application/pdf',
							fileName: 'output.pdf',
							controllerRef: (controller: RendererController | null) => {
								canvasControllerRef.current = controller;
							},
							onLocationClick: handleLocationClick,
						})
					) : (
						<div className='canvas-fallback'>
							{t('Canvas renderer not available')}
						</div>
					)}
				</div>
			);
		}

		return null;
	}, [
		effectiveFormat,
		compiledPdf,
		compiledCanvas,
		pdfRendererPlugin,
		useEnhancedRenderer,
		handleSavePdf,
		handleDownloadPdf,
		handleLocationClick,
	]);

	const hasAnyOutput = compiledPdf || compiledCanvas;

	return (
		<div
			className={`ui-viewer ${className}`}
			data-role='typeset-output'
			style={{ position: 'relative' }}
		>
			<div className='ui-panel-header' data-role='output' data-shrink='true'>
				<div
					className='ui-tab-list scroll-x'
					data-role='output'
					data-variant='switcher'
					ref={outputTabsRef}
				>
					<button
						type='button'
						className={`ui-tab ${currentView === 'log' ? 'active' : ''}`}
						onClick={() => currentView !== 'log' && toggleOutputView()}
					>
						<div
							className='ui-status-dot'
							style={{ backgroundColor: indicatorColor }}
						/>
						{t('Errors and log')}
					</button>

					<button type='button' className={`ui-tab ${currentView === 'output' ? 'active' : ''}`} aria-pressed={currentView==='output'} disabled={!hasAnyOutput} onClick={()=>{if(currentView==='log')toggleOutputView();}}>{t('PDF preview')}</button>
				</div>
				{currentView === 'output' && <LivePreviewBadge />}
                <WorkspaceMenu label={t('Preview options')} compact>
                  <button className='button' type='button' disabled={!hasAnyOutput} onClick={()=>{handleTabSwitch('pdf');if(currentView==='log')toggleOutputView();}}>{t('PDF')}</button>
                  <button className='button' type='button' disabled={!hasAnyOutput} onClick={()=>{handleTabSwitch('canvas-pdf');if(currentView==='log')toggleOutputView();}}>{t('Canvas (PDF)')}</button>
                </WorkspaceMenu>

			</div>

			{logIndicator==='error'&&hasAnyOutput&&<p className='az-output-stale' role='status'>{t('Compilation failed. PDF preview shows the last successful version.')}</p>}
			{logIndicator==='warn'&&texErrors>0&&currentView==='output'&&<p className='az-output-stale' data-kind='errors' role='alert'><span>{t('The PDF is ready, but {{count}} errors may have changed parts of it.',{count:texErrors})}</span><button type='button' className='button' onClick={()=>toggleOutputView()}>{t('Show the errors')}</button></p>}
			{restored&&logIndicator!=='error'&&currentView==='output'&&<p className='az-output-stale' data-kind='restored' role='status'>{t('Last compiled version')}</p>}
			{!compileLog && !hasAnyOutput && isCompiling ? (
				<FirstPdf />
			) : !compileLog && !hasAnyOutput ? (
				<div className='empty-state ui-empty-state'>
					<p>
						{t(
							'No output available. Compile a {typesetter} document to see results.',
							{ typesetter: t('LaTeX') },
						)}
					</p>
				</div>
			) : (
				<>
					{currentView === 'log' && (
						<div className='log-view-container'>
							{loggerPlugin ? (
								<div className='split-log-view'>
									<ResizablePanel
										direction='vertical'
										alignment='end'
										height={visualizerHeight}
										minHeight={150}
										maxHeight={600}
										className='visualizer-panel-wrapper'
										onResize={handleVisualizerResize}
										collapsed={visualizerCollapsed}
										onCollapse={handleVisualizerCollapse}
									>
										<div className='visualizer-panel'>
											{React.createElement(loggerPlugin.renderVisualizer, {
												log: compileLog,
												onLineClick: handleLineClick,
											})}
										</div>
									</ResizablePanel>

									<div className='raw-log-panel'>
										<pre className='log-viewer ui-code-block' data-wrap='true'>
											{compileLog}
										</pre>
									</div>
								</div>
							) : (
								<div className='log-viewer ui-code-block' data-wrap='true'>
									<pre>{compileLog}</pre>
								</div>
							)}
						</div>
					)}

					<div
						style={{ display: currentView === 'output' ? 'contents' : 'none' }}
					>
						{outputViewerContent}
					</div>
				</>
			)}

			{sourceMapAvailable && currentView !== 'log' && (
				<SourceMapFloatingButton
					onForwardSync={() => {
						document.dispatchEvent(
							new CustomEvent('trigger-sourcemap-forward'),
						);
					}}
				/>
			)}
		</div>
	);
};

export default LaTeXOutput;
