import {watchAutoCompile} from '../../services/AutoCompileScheduler';
import {livePreviewService} from '../../services/LivePreviewService';
// src/components/output/LaTeXCompileButton.tsx
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { t } from '@/i18n';
import {cloudRuntime} from '../lab/cloudRuntime';
import { createNamedLogger } from '@/logging';
import PositionedDropdown from '../common/PositionedDropdown';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useCollab } from '../../hooks/useCollab';
import { useFileTree } from '../../hooks/useFileTree';
import { useLaTeX } from '../../hooks/useLaTeX';
import { useSettings } from '../../hooks/useSettings';
import { useProperties } from '../../hooks/useProperties';
import type { CompileRequestDetail } from '../../types/compilation';
import type { DocumentList } from '../../types/documents';
import type { FileNode } from '../../types/files';
import type { LaTeXOutputFormat, LaTeXEngine } from '../../types/latex';
import {
	getFilenameFromPath,
	isLatexFile,
	isLatexMainFile,
	isTemporaryFile,
} from '../../utils/fileUtils';
import { filePathCacheService } from '../../services/FilePathCacheService';
import { fileStoreService } from '../../services/FileStoreService';
import { latexService } from '../../services/LaTeXService';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {engineName} from '../../services/AutomaticLaTeXCompiler';
import { BUSYTEX_BUNDLE_LABELS, currentBundle } from '../../extensions/texlyre-busytex/BusyTeXService';
import {
	ChevronDownIcon,
	ClearCompileIcon,
	OptionsIcon,
	PlayIcon,
	ResetIcon,
	StopIcon,
	TrashIcon,
} from '../common/Icons';

const moduleLog = createNamedLogger('LaTeXCompileButton');

interface LaTeXCompileButtonProps {
	dropdownKey: string;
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
	shouldNavigateOnCompile?: boolean;
	useSharedSettings?: boolean;
	// Whether this instance takes `compile-request` events; only one should.
	acceptsCompileRequests?: boolean;
}

const SWIFT_ENGINES: Array<{ label: string; value: LaTeXEngine }> = [
	{ label: 'pdfTeX (SwiftLaTeX)', value: 'pdftex' },
	{ label: 'XeTeX (SwiftLaTeX)', value: 'xetex' },
];

const BUSYTEX_ENGINES: Array<{ label: string; value: LaTeXEngine }> = [
	{ label: 'pdfTeX (BusyTeX)', value: 'busytex-pdftex' },
	{ label: 'XeTeX (BusyTeX)', value: 'busytex-xetex' },
	{ label: 'LuaTeX (BusyTeX)', value: 'busytex-luatex' },
];

const LaTeXCompileButton: React.FC<LaTeXCompileButtonProps> = ({
	dropdownKey,
	className = '',
	selectedDocId,
	documents,
	onNavigateToLinkedFile,
	onExpandLatexOutput,
	linkedFileInfo,
	shouldNavigateOnCompile = false,
	useSharedSettings = false,
	acceptsCompileRequests = false,
}) => {
	const {
		isCompiling,
		isInitializing,
		setIsInitializing,
		isExporting,
		compileDocument,
		stopCompilation,
		clearCache,
		compileWithClearCache,
	} = useLaTeX();
	const { selectedFileId, getFile, fileTree } = useFileTree();
	const { data: doc, changeData: changeDoc } = useCollab<DocumentList>();
	const { getSetting } = useSettings();
	const { getProperty, setProperty, registerProperty, unregisterProperty } =
		useProperties();
	const [autoMainFile, setAutoMainFile] = useState<string | undefined>();
	const [livePreview, setLivePreview] = useState(() => livePreviewService.isEnabled());
	const [availableTexFiles, setAvailableTexFiles] = useState<string[]>([]);
	const [isChangingEngine, setIsChangingEngine] = useState(false);
	const [bundleCacheStatus, setBundleCacheStatus] = useState<
		Record<string, boolean>
	>({});
	const [isDeletingBundle, setIsDeletingBundle] = useState<string | null>(null);

	const isInitializingRef = useRef(false);
	const dropdownRef = useRef<HTMLDivElement>(null);
	const [isDropdownOpen, setIsDropdownOpen] = usePersistentState(
		dropdownKey,
		false,
	);
	const [isCacheOptionsOpen, setIsCacheOptionsOpen] = usePersistentState(
		`${dropdownKey}-cache`,
		false,
	);
	const propertiesRegistered = useRef(false);
	const [lastCompile,setLastCompile]=useState<CompileOutcome|null>(null);
	useEffect(()=>compileResultService.subscribe(value=>{if(value.logType==='latex')setLastCompile(value);}),[]);

	const projectId = fileStoreService.getCurrentProjectId() || undefined;

	const settingEngine =
		(getSetting('latex-engine')?.value as LaTeXEngine) ?? 'pdftex';
	const settingFormat =
		(getSetting('latex-default-format')?.value as LaTeXOutputFormat) ?? 'pdf';
	const settingBundle =
		(getSetting('latex-busytex-bundles')?.value as string) ?? 'core';
	const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
	useEffect(()=>{const listener=(event:Event)=>{const detail=(event as CustomEvent).detail;setAttemptLabel(t('Trying {{engine}} ({{index}}/{{total}})…',detail));};document.addEventListener('aztex-compiler-attempt',listener);return()=>document.removeEventListener('aztex-compiler-attempt',listener);},[]);

	const propMainFile = getProperty('latex-main-file', {
		scope: 'project',
		projectId,
	}) as string | undefined;
	const propEngine = getProperty('latex-engine', {
		scope: 'project',
		projectId,
	}) as LaTeXEngine | undefined;
	const propFormat = getProperty('latex-output-format', {
		scope: 'project',
		projectId,
	}) as LaTeXOutputFormat | undefined;
	const propBundle = getProperty('latex-busytex-bundle', {
		scope: 'project',
		projectId,
	}) as string | undefined;

	const sharedReportSettings = useSharedSettings || Boolean(projectId && cloudRuntime.projects.has(projectId));
	const projectMainFile = sharedReportSettings
		? doc?.projectMetadata?.mainFile
		: undefined;
	const projectEngine = sharedReportSettings
		? doc?.projectMetadata?.latexEngine
		: undefined;
	const projectFormat = sharedReportSettings
		? doc?.projectMetadata?.latexOutputFormat
		: undefined;

	const effectiveMainFile = projectMainFile || propMainFile || autoMainFile;
	const effectiveEngine = projectEngine || propEngine || settingEngine;
	const projectEngineMode=sharedReportSettings?doc?.projectMetadata?.latexEngineMode:undefined;
	const propEngineMode=getProperty('latex-engine-mode',{scope:'project',projectId}) as 'auto'|'manual'|undefined;
	const automatic=(projectEngineMode||propEngineMode||(projectEngine?'manual':'auto'))==='auto';
	const [attemptLabel,setAttemptLabel]=useState('');
	const effectiveFormat = projectFormat || propFormat || settingFormat;
	const effectiveBundle = currentBundle(propBundle || settingBundle);
	const effectiveAutoCompileOnSave = sharedReportSettings
		? (doc?.projectMetadata?.latexAutoCompileOnSave ?? false)
		: false;

	const isBusyTeX = automatic||effectiveEngine.startsWith('busytex-');

	const compileStateRef = useRef({
		mainFile: effectiveMainFile,
		format: effectiveFormat,
		engine: effectiveEngine,
		automatic,
		isCompiling,
	});
	compileStateRef.current = {
		mainFile: effectiveMainFile,
		format: effectiveFormat,
		engine: effectiveEngine,
		automatic,
		isCompiling,
	};

	useEffect(() => {
		if (propertiesRegistered.current) return;
		propertiesRegistered.current = true;

		registerProperty({
			id: 'latex-main-file',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: undefined,
		});

		registerProperty({id:'latex-engine-mode',category:'Compilation',subcategory:'LaTeX',defaultValue:undefined});
		registerProperty({
			id: 'latex-engine',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: 'pdftex',
		});

		registerProperty({
			id: 'latex-output-format',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: 'pdf',
		});

		registerProperty({
			id: 'latex-busytex-bundle',
			category: 'Compilation',
			subcategory: 'LaTeX',
			defaultValue: 'core',
		});
	}, [registerProperty]);

	useEffect(() => {
		if (!propBundle) return;
		latexService.setBusyTeXBundles([propBundle]);
	}, [propBundle]);

	useEffect(() => {
		const handleDownloadProgress = (event: CustomEvent) => {
			setDownloadProgress(event.detail.percent);
		};
		document.addEventListener(
			'busytex-download-progress',
			handleDownloadProgress as EventListener,
		);
		return () => {
			document.removeEventListener(
				'busytex-download-progress',
				handleDownloadProgress as EventListener,
			);
		};
	}, []);

	useEffect(() => {
		if (!isInitializing) setDownloadProgress(null);
	}, [isInitializing]);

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

		const findFileById = (
			nodes: FileNode[],
			fileId: string,
		): FileNode | undefined => {
			for (const node of nodes) {
				if (node.id === fileId) return node;
				if (node.children) {
					const match = findFileById(node.children, fileId);
					if (match) return match;
				}
			}
			return undefined;
		};

		const allTexFiles = findTexFiles(fileTree);
		setAvailableTexFiles(allTexFiles);

		if (
			selectedDocId &&
			linkedFileInfo?.filePath &&
			isLatexMainFile(linkedFileInfo.filePath)
		) {
			setAutoMainFile(linkedFileInfo.filePath);
			return;
		}

		if (selectedFileId) {
			const file = findFileById(fileTree, selectedFileId);
			if (file && isLatexMainFile(file.path)) {
				setAutoMainFile(file.path);
				return;
			}
		}

		if (autoMainFile && allTexFiles.includes(autoMainFile)) return;
		setAutoMainFile(allTexFiles[0]);
	}, [selectedFileId, fileTree, selectedDocId, linkedFileInfo, autoMainFile]);

	useEffect(() => {
		if (effectiveMainFile) {
			filePathCacheService.setMainFilePath(effectiveMainFile);
		}
	}, [effectiveMainFile]);

	useEffect(() => {
		if (!sharedReportSettings || !projectEngine || automatic || isCompiling) return;
		if (projectEngine === latexService.getCurrentEngineType()) return;
		latexService.setEngine(projectEngine as LaTeXEngine).catch((err) => {
			moduleLog.error('Failed to sync shared engine:', err);
		});
	}, [projectEngine, sharedReportSettings, automatic, isCompiling]);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Node;

			if (dropdownRef.current && !dropdownRef.current.contains(target)) {
				const portaledDropdown = document.querySelector('.latex-dropdown');
				if (portaledDropdown && portaledDropdown.contains(target)) {
					return;
				}
				setIsDropdownOpen(false);
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
		};
	}, [setIsDropdownOpen]);

	const initialAutoCompile=useRef({key:'',queued:false});
	useEffect(() => {
        if(!effectiveAutoCompileOnSave)initialAutoCompile.current={key:'',queued:false};
        if(!acceptsCompileRequests||!sharedReportSettings||!effectiveAutoCompileOnSave||!effectiveMainFile)return;
        const key=projectId+'/'+effectiveMainFile.replace(/^\//,'');if(initialAutoCompile.current.key!==key)initialAutoCompile.current={key,queued:false};
        return watchAutoCompile(projectId,()=>{initialAutoCompile.current.queued=true;document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));},()=>livePreviewService.isActive()?4000:1200,!initialAutoCompile.current.queued);
    },[acceptsCompileRequests,sharedReportSettings,effectiveAutoCompileOnSave,effectiveMainFile,projectId]);

	useEffect(() => {
		if (!sharedReportSettings) return;

		const handleCompileWithEngine = async (
			event: CustomEvent<{ engine: LaTeXEngine }>,
		) => {
			const requestedEngine = event.detail?.engine;

			if (
				!requestedEngine ||
				compileStateRef.current.isCompiling ||
				isInitializingRef.current
			) {
				return;
			}

			isInitializingRef.current = true;
			setIsInitializing(true);
			compileStateRef.current={...compileStateRef.current,engine:requestedEngine,automatic:false};

			try {
				if (projectEngine) {
					changeDoc((d) => {
						if (!d.projectMetadata) {
							d.projectMetadata = { name: '', description: '' };
						}
						d.projectMetadata.latexEngine = requestedEngine;
						d.projectMetadata.latexEngineMode = 'manual';
					});
				} else {
					setProperty('latex-engine-mode','manual',{scope:'project',projectId});
					setProperty('latex-engine', requestedEngine, {
						scope: 'project',
						projectId,
					});
				}

				if (requestedEngine !== latexService.getCurrentEngineType()) {
					await latexService.setEngine(requestedEngine);
				}
			} catch (error) {
				moduleLog.error('Failed to initialize requested compiler:', error);
				return;
			} finally {
				isInitializingRef.current = false;
				setIsInitializing(false);
			}

			document.dispatchEvent(new CustomEvent('trigger-compile'));
		};

		document.addEventListener(
			'trigger-compile-with-engine',
			handleCompileWithEngine,
		);

		return () => {
			document.removeEventListener(
				'trigger-compile-with-engine',
				handleCompileWithEngine,
			);
		};
	}, [
		sharedReportSettings,
		projectEngine,
		projectId,
		changeDoc,
		setProperty,
		setIsInitializing,
	]);

	useEffect(() => {
		if (!isBusyTeX || !isCacheOptionsOpen) return;

		const checkBundleCache = async () => {
			const status: Record<string, boolean> = {};
			for (const bundleId of Object.keys(BUSYTEX_BUNDLE_LABELS)) {
				status[bundleId] = await latexService.isBusyTeXBundleCached(bundleId);
			}
			setBundleCacheStatus(status);
		};

		checkBundleCache();
	}, [isBusyTeX, isCacheOptionsOpen]);

	const handleResetProperties = () => {
		unregisterProperty('latex-main-file', { scope: 'project', projectId });
		unregisterProperty('latex-engine', { scope: 'project', projectId });
		unregisterProperty('latex-engine-mode', { scope: 'project', projectId });
		unregisterProperty('latex-output-format', { scope: 'project', projectId });
		unregisterProperty('latex-busytex-bundle', { scope: 'project', projectId });
		latexService.setBusyTeXBundles([settingBundle]);
	};

	const shouldNavigateToMain = useCallback(async (): Promise<boolean> => {
		const navigationSetting =
			(getSetting('latex-auto-navigate-to-main')?.value as string) ??
			'conditional';

		if (navigationSetting === 'never') {
			return false;
		}

		if (navigationSetting === 'always') {
			return true;
		}

		if (navigationSetting === 'conditional') {
			if (selectedFileId) {
				try {
					const currentFile = await getFile(selectedFileId);
					if (currentFile && isLatexFile(currentFile.path)) {
						return false;
					}
				} catch (error) {
					moduleLog.warn('Error getting current file:', error);
				}
			}

			if (
				selectedDocId &&
				linkedFileInfo?.filePath &&
				isLatexFile(linkedFileInfo.filePath)
			) {
				return false;
			}

			return true;
		}

		return false;
	}, [getSetting, selectedFileId, getFile, selectedDocId, linkedFileInfo]);

	const runCompile = async (mainFile: string, clean = false) => {
		setIsInitializing(true);
		if (onExpandLatexOutput) {
			onExpandLatexOutput();
		}

		const shouldNavigate = await shouldNavigateToMain();

		if (shouldNavigateOnCompile && shouldNavigate) {
			if (linkedFileInfo?.filePath === mainFile && onNavigateToLinkedFile) {
				onNavigateToLinkedFile();
			} else {
				document.dispatchEvent(
					new CustomEvent('navigate-to-compiled-file', {
						detail: {
							filePath: mainFile,
						},
					}),
				);
			}
		}

		const state=compileStateRef.current;
		if (!state.automatic && state.engine !== latexService.getCurrentEngineType()) {
			await latexService.setEngine(state.engine);
		}

		if (clean) {
			await compileWithClearCache(mainFile, state.format, state.automatic);
		} else {
			await compileDocument(mainFile, state.format, state.automatic);
		}
	};

	const handleCompileOrStop = async () => {
		if (isCompiling) {
			stopCompilation();
		} else if (effectiveMainFile) {
			await runCompile(effectiveMainFile);
		}
	};

	const handleCompileRequest = ({
		mainFile,
		clean,
		respond,
	}: CompileRequestDetail) => {
		const target = mainFile ?? effectiveMainFile;
		if (!target) {
			respond(
				'This LaTeX project has no main file. Pass main_file with the .tex file to compile.',
			);
			return;
		}
		if (!isLatexMainFile(target)) {
			respond(
				`${target} is not a LaTeX main file (.tex). This is a LaTeX project; if the document is Typst, ask the user to change the project type in TeXlyre (pencil icon next to the project name).`,
			);
			return;
		}
		if (isCompiling || isInitializing || isChangingEngine || isExporting) {
			respond('Another compile or export is in progress. Try again shortly.');
			return;
		}

		respond();
		runCompile(target, clean).catch((error) => {
			moduleLog.error('Requested compile failed:', error);
		});
	};
	const compileRequestRef = useRef(handleCompileRequest);
	useEffect(() => {
		compileRequestRef.current = handleCompileRequest;
	});

	useEffect(() => {
		if (!acceptsCompileRequests) return;
		const handler = (event: CustomEvent<CompileRequestDetail>) =>
			compileRequestRef.current(event.detail);
		document.addEventListener('compile-request', handler);
		return () => document.removeEventListener('compile-request', handler);
	}, [acceptsCompileRequests]);

	const handleClearCache = async () => {
		try {
			await clearCache();
		} catch (error) {
			moduleLog.error('Failed to clear cache:', error);
		}
	};

	const handleClearCacheAndCompile = useCallback(async () => {
		if (!effectiveMainFile) return;

		if (onExpandLatexOutput) {
			onExpandLatexOutput();
		}

		const shouldNavigate = await shouldNavigateToMain();

		if (shouldNavigateOnCompile && shouldNavigate) {
			if (
				linkedFileInfo?.filePath === effectiveMainFile &&
				onNavigateToLinkedFile
			) {
				onNavigateToLinkedFile();
			} else {
				document.dispatchEvent(
					new CustomEvent('navigate-to-compiled-file', {
						detail: {
							filePath: effectiveMainFile,
						},
					}),
				);
			}
		}

		try {
			await runCompile(effectiveMainFile,true);
		} catch (error) {
			moduleLog.error('Failed to compile with cache clear:', error);
		}
	}, [
		effectiveMainFile,
		onExpandLatexOutput,
		shouldNavigateOnCompile,
		linkedFileInfo,
		onNavigateToLinkedFile,
		compileWithClearCache,
		shouldNavigateToMain,
	]);

	useEffect(() => {
		const buttonElement = document.querySelector('.header-compile-button');
		if (buttonElement) {
			(buttonElement as any).clearAndCompile = handleClearCacheAndCompile;
		}
	}, [handleClearCacheAndCompile]);

	const toggleDropdown = (e: React.MouseEvent) => {
		e.stopPropagation();
		setIsDropdownOpen(!isDropdownOpen);
	};

	const handleEngineChange = async (engine: string) => {
        const mode=engine==='auto'?'auto':'manual';
        if(sharedReportSettings){changeDoc(d=>{if(!d.projectMetadata)d.projectMetadata={name:'',description:''};d.projectMetadata.latexEngineMode=mode;if(mode==='manual')d.projectMetadata.latexEngine=engine as LaTeXEngine;});}
        else{setProperty('latex-engine-mode',mode,{scope:'project',projectId});if(mode==='manual')setProperty('latex-engine',engine,{scope:'project',projectId});}
    };

	const handleMainFileChange = (filePath: string) => {
		if (sharedReportSettings && projectMainFile) {
			if (!changeDoc) return;
			changeDoc((d) => {
				if (!d.projectMetadata) {
					d.projectMetadata = { name: '', description: '' };
				}
				d.projectMetadata.mainFile = filePath === 'auto' ? undefined : filePath;
			});
		} else {
			const newMainFile = filePath === 'auto' ? undefined : filePath;
			setProperty('latex-main-file', newMainFile, {
				scope: 'project',
				projectId,
			});
		}
	};

	const handleShareMainFile = (checked: boolean) => {
		if (!sharedReportSettings || !changeDoc) return;

		changeDoc((d) => {
			if (!d.projectMetadata) {
				d.projectMetadata = { name: '', description: '' };
			}
			if (checked) {
				d.projectMetadata.mainFile = propMainFile || autoMainFile;
			} else {
				delete d.projectMetadata.mainFile;
			}
		});
	};

	const handleShareEngine = (checked: boolean) => {
		if (!sharedReportSettings || !changeDoc) return;

		changeDoc((d) => {
			if (!d.projectMetadata) {
				d.projectMetadata = { name: '', description: '' };
			}
			if (checked) {
				d.projectMetadata.latexEngine = effectiveEngine;
			} else {
				delete d.projectMetadata.latexEngine;
			}
		});
	};

	const handleShareFormat = (checked: boolean) => {
		if (!sharedReportSettings || !changeDoc) return;

		changeDoc((d) => {
			if (!d.projectMetadata) {
				d.projectMetadata = { name: '', description: '' };
			}
			if (checked) {
				d.projectMetadata.latexOutputFormat = effectiveFormat;
			} else {
				delete d.projectMetadata.latexOutputFormat;
			}
		});
	};

	const handleAutoCompileOnSaveChange = (checked: boolean) => {
		if (!sharedReportSettings || !changeDoc) return;

		changeDoc((d) => {
			if (!d.projectMetadata) {
				d.projectMetadata = { name: '', description: '' };
			}
			d.projectMetadata.latexAutoCompileOnSave = checked;
		});
	};

	const handleBundleChange = (bundleId: string) => {
		setProperty('latex-busytex-bundle', bundleId, {
			scope: 'project',
			projectId,
		});
		latexService.setBusyTeXBundles([bundleId]);
	};

	const handleDeleteBundle = async (bundleId: string) => {
		setIsDeletingBundle(bundleId);
		try {
			await latexService.deleteBusyTeXBundle(bundleId);
			setBundleCacheStatus((prev) => ({ ...prev, [bundleId]: false }));
		} catch (error) {
			moduleLog.error('Failed to delete bundle:', error);
		} finally {
			setIsDeletingBundle(null);
		}
	};

	const getDisplayName = (path?: string) => {
		if (selectedDocId && linkedFileInfo?.filePath === path && documents) {
			const doc = documents.find((d) => d.id === selectedDocId);
			if (doc) {
				return `${doc.name} ${t('(linked)')}`;
			}
		}

		return getFilenameFromPath(path, '.tex');
	};

	const isDisabled =
		(isInitializing&&!isCompiling) ||
		isExporting ||
		(!isCompiling && (!effectiveMainFile || isChangingEngine));

	return (
		<div className={`ui-control-cluster ${className}`} ref={dropdownRef}>
			<div
				className='ui-button-group ui-split-button'
				data-variant='joined'
				data-size='control'
				data-trigger-group='true'
			>
				<button
					type='button'
					className={`ui-split-main compile-button ${isCompiling ? 'compiling' : ''} ${isInitializing ? 'initializing' : ''} ${isChangingEngine ? 'loading' : ''}`}
					aria-label={t(isCompiling?'Stop Compilation':'Compile PDF')}
					onClick={handleCompileOrStop}
					disabled={isDisabled}
					title={
						isCompiling
							? `${t('Stop Compilation')} ${sharedReportSettings ? t('(F8)') : ''}`
							: isChangingEngine
								? t('Switching Engine...')
								: `${t('Compile {typesetter}', { typesetter: t('LaTeX') })} ${sharedReportSettings ? t('(F9)') : ''}`
					}
				>
					{isCompiling ? (
						<span className='az-compile-ring'>
							<StopIcon />
						</span>
					) : isInitializing ? (
						<div
							className={`loading-spinner${downloadProgress != null ? ' has-progress' : ''}`}
							style={
								downloadProgress != null
									? ({ '--progress': downloadProgress } as React.CSSProperties)
									: undefined
							}
						>
							{downloadProgress != null && (
								<span className='loading-spinner-progress'>
									{downloadProgress}
								</span>
							)}
						</div>
					) : (
						<PlayIcon />
					)}
					<span className='lab-compile-label' title={isCompiling?attemptLabel:undefined}>{t(isCompiling ? 'Stop' : isInitializing ? 'Loading engine…' : 'Compile')}</span>
				</button>

				<button
					type='button'
					className='ui-split-toggle dropdown-toggle'
					onClick={toggleDropdown}
					disabled={isChangingEngine}
					title={t('Compilation Options')}
					aria-label={t('Compilation Options')}
					aria-expanded={isDropdownOpen}
				>
					<OptionsIcon />
				</button>
			</div>

			<PositionedDropdown
				isOpen={isDropdownOpen}
				triggerElement={
					dropdownRef.current?.querySelector(
						'[data-trigger-group]',
					) as HTMLElement
				}
				className='latex-dropdown'
			>
				<div className='ui-menu-section' data-variant='control'>
					<div className='ui-toolbar' data-justify='between' data-gap='sm'>
						<div className='ui-menu-title' data-variant='control'>
							{t('Main File:')}
						</div>
						<button
							type='button'
							className='ui-icon-button'
							data-variant='control'
							onClick={handleResetProperties}
							title={t('Reset to global settings')}
							disabled={isChangingEngine || isCompiling}
						>
							<ResetIcon />
						</button>
					</div>
					<div className='ui-menu-value' title={effectiveMainFile}>
						{getDisplayName(effectiveMainFile)}
						{projectMainFile && (
							<span className='ui-status' data-tone='accent'>
								{t('(shared)')}
							</span>
						)}
					</div>
				</div>
				{sharedReportSettings && (
					<div className='ui-menu-section' data-variant='control'>
						<div className='ui-menu-label'>{t('Select main file:')}</div>
						<select
							value={projectMainFile || propMainFile || 'auto'}
							onChange={(e) => handleMainFileChange(e.target.value)}
							className='ui-field-control'
							disabled={isChangingEngine || isCompiling}
						>
							<option value='auto'>{t('Auto-detect')}</option>
							{availableTexFiles.map((filePath) => (
								<option key={filePath} value={filePath}>
									{getFilenameFromPath(filePath, '.tex')}
								</option>
							))}
						</select>
						<label className='ui-menu-item checkbox-control'>
							<input
								type='checkbox'
								checked={!!projectMainFile}
								onChange={(e) => handleShareMainFile(e.target.checked)}
								disabled={isChangingEngine || isCompiling || !effectiveMainFile}
							/>
							{t('Share with collaborators')}
						</label>
					</div>
				)}

				<div className='ui-menu-section' data-variant='control'>
					<div className='ui-toolbar' data-justify='between' data-gap='sm'>
						<div className='ui-menu-title' data-variant='control'>
							{t('{typesetter} Engine:', { typesetter: t('LaTeX') })}
						</div>
					</div>
					<div className='ui-toolbar' data-gap='sm'>
						<select
							value={automatic?'auto':effectiveEngine}
							onChange={(e) => handleEngineChange(e.target.value)}
							className='ui-field-control'
							disabled={isChangingEngine || isCompiling}
						>
							<option value='auto'>{t('Automatic (recommended)')}</option>
							<optgroup label={t('SwiftLaTeX (TeX Live 2020)')}>
								{SWIFT_ENGINES.map(({ label, value }) => (
									<option key={value} value={value}>
										{t(label)}
									</option>
								))}
							</optgroup>
							<optgroup label={t('BusyTeX (TeX Live 2026)')}>
								{BUSYTEX_ENGINES.map(({ label, value }) => (
									<option key={value} value={value}>
										{t(label)}
									</option>
								))}
							</optgroup>
						</select>
						{isBusyTeX && (
							<button
								type='button'
								className={`ui-icon-button ${isCacheOptionsOpen ? 'active' : ''}`}
								data-variant='control'
								onClick={() => setIsCacheOptionsOpen(!isCacheOptionsOpen)}
								title={t('Bundle Cache Options')}
								disabled={isChangingEngine || isCompiling}
							>
								<OptionsIcon />
							</button>
						)}
					</div>
					<p className='az-fine-print'>{t(automatic?'Detect document requirements and try a compatible compiler if needed. An explicit compiler choice is always respected.':'This compiler is fixed. Automatic fallback is disabled.')}</p>
					{lastCompile?.engine&&<p className='az-fine-print'>{t('Last compiler: {{engine}}',{engine:engineName(lastCompile.engine)})}</p>}
					{isBusyTeX && isCacheOptionsOpen && (
						<div
							className='ui-card ui-stack'
							data-surface='secondary'
							data-padding='sm'
							data-gap='sm'
						>
							<div className='ui-menu-label'>
								{t('Bundle for next compile:')}
							</div>
							<select
								value={effectiveBundle}
								onChange={(e) => handleBundleChange(e.target.value)}
								className='ui-field-control'
								disabled={isChangingEngine || isCompiling}
							>
								{Object.entries(BUSYTEX_BUNDLE_LABELS).map(([id, label]) => (
									<option key={id} value={id}>
										{t(label)}
									</option>
								))}
							</select>
							<div
								className='ui-menu-label'
								style={{ marginTop: 'var(--space-sm)' }}
							>
								{t('Cached bundles:')}
							</div>
							{Object.entries(BUSYTEX_BUNDLE_LABELS).map(
								([bundleId, label]) => (
									<div
										key={bundleId}
										className='ui-toolbar ui-meta'
										data-gap='sm'
									>
										<span className='ui-control-label'>{t(label)}</span>
										<span
											className='ui-status'
											data-tone={
												bundleCacheStatus[bundleId] ? 'success' : 'muted'
											}
										>
											{bundleCacheStatus[bundleId]
												? t('cached')
												: t('not downloaded')}
										</span>
										{bundleCacheStatus[bundleId] && (
											<button
												type='button'
												className='ui-icon-button'
												data-variant='ghost'
												data-tone='danger'
												onClick={() => handleDeleteBundle(bundleId)}
												disabled={isDeletingBundle === bundleId || isCompiling}
												title={t('Delete cached bundle')}
											>
												<TrashIcon />
											</button>
										)}
									</div>
								),
							)}
						</div>
					)}
					{sharedReportSettings && (
						<label className='ui-menu-item checkbox-control'>
							<input
								type='checkbox'
								checked={!!projectEngine}
								onChange={(e) => handleShareEngine(e.target.checked)}
								disabled={isChangingEngine || isCompiling}
							/>
							{t('Share with collaborators')}
						</label>
					)}
					{isChangingEngine && (
						<div className='engine-status'>{t('Switching engine...')}</div>
					)}
				</div>

				<div className='ui-menu-section' data-variant='control'>
					<div className='ui-toolbar' data-justify='between' data-gap='sm'>
						<div className='ui-menu-title' data-variant='control'>
							{t('Output Format:')}
						</div>
					</div>
					<div className='ui-toolbar' data-gap='sm'>
						<select
							value={effectiveFormat}
							onChange={(e) => {
								const format = e.target.value as LaTeXOutputFormat;
								if (sharedReportSettings && projectFormat) {
									if (!changeDoc) return;
									changeDoc((d) => {
										if (!d.projectMetadata) {
											d.projectMetadata = { name: '', description: '' };
										}
										d.projectMetadata.latexOutputFormat = format;
									});
								} else {
									setProperty('latex-output-format', format, {
										scope: 'project',
										projectId,
									});
								}
							}}
							className='ui-field-control'
							disabled={isChangingEngine || isCompiling}
						>
							<option value='pdf'>{t('PDF')}</option>
							<option value='canvas-pdf'>{t('Canvas (PDF)')}</option>
						</select>
					</div>
					{/* TODO (fabawi): disabled for now as it conflicts with the output setting from tabs*/}
					{/* {sharedReportSettings &&
            <label className='ui-menu-item checkbox-control'>
              <input
                type="checkbox"
                checked={!!projectFormat}
                onChange={(e) => handleShareFormat(e.target.checked)}
                disabled={isChangingEngine || isCompiling} />
              {t('Share with collaborators')}
            </label>
          } */}
				</div>

				<div className='ui-menu-section' data-variant='control'>
					{sharedReportSettings && (
						<label className='ui-menu-item checkbox-control'>
							<input
								type='checkbox'
								checked={effectiveAutoCompileOnSave}
								onChange={(e) =>
									handleAutoCompileOnSaveChange(e.target.checked)
								}
								disabled={isCompiling}
							/>

							{t('Auto-compile on save')}
						</label>
					)}
					<label
						className='ui-menu-item checkbox-control'
						title={t('Shows edits in the PDF while you type. Uses more memory.')}
					>
						<input
							type='checkbox'
							checked={livePreview}
							onChange={(e) => {
								livePreviewService.setEnabled(e.target.checked);
								setLivePreview(e.target.checked);
							}}
						/>

						{t('Live preview')}
					</label>

					<div
						className='ui-menu-item'
						onClick={handleClearCache}
						title={t('Clear compilation cache and source files')}
					>
						<TrashIcon />
						{t('Clear Cache')}
					</div>
					<div
						className='ui-menu-item'
						onClick={handleClearCacheAndCompile}
						title={`${t('Clear cache and compile')} ${sharedReportSettings ? t('(Shift+F9)') : ''}`}
					>
						<ClearCompileIcon />
						{t('Clear & Compile')}
					</div>
				</div>
			</PositionedDropdown>
		</div>
	);
};

export default LaTeXCompileButton;
