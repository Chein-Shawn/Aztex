// src/services/LaTeXService.ts
import { countTexErrors } from '../utils/texErrors';
import { nanoid } from 'nanoid';

import { t } from '@/i18n';
import { createNamedLogger } from '@/logging';
import {
	swiftLaTeXService,
	type SwiftEngineType,
} from '../extensions/swiftlatex/SwiftLaTeXService';
import { busyTexService } from '../extensions/texlyre-busytex/BusyTeXService';
import { busyTeXEngine, type BusyTeXEngineType } from '../extensions/texlyre-busytex/BusyTeXEngine';
import type { CompileResult } from '../types/compilation';
import type { FileNode } from '../types/files';
import type {LaTeXEngine} from '../types/latex';
import { stripAnnotations } from '../utils/fileCommentUtils';
import { downloadFiles } from '../utils/archiveUtils';
import { isTemporaryFile } from '../utils/fileUtils';
import { fileStoreService } from './FileStoreService';
import { filePathCacheService } from './FilePathCacheService';
import { latexSourceMapService } from './LaTeXSourceMapService';
import { forgetLastPdf, readLastPdf, saveLastPdf, sourceFingerprint, stillCurrent } from './LastPdfService';
import {collabService} from './CollabService';
import {livePreviewService} from './LivePreviewService';
import {executeEnginePlan,planEngines,engineName} from './AutomaticLaTeXCompiler';
import {
	notificationService,
	shouldShowNotification,
	type NotificationOptions,
} from './NotificationService';

const moduleLog = createNamedLogger('LaTeXService');

export type EngineType = LaTeXEngine;

type LaTeXNotificationOptions = NotificationOptions<string>;
type ExportFile = { content: Uint8Array; name: string; mimeType: string };

const SUPPORTED_ENGINES: EngineType[] = [
	'pdftex',
	'xetex',
	'busytex-pdftex',
	'busytex-xetex',
	'busytex-luatex',
];

function isBusyTeXEngine(engine: EngineType): engine is BusyTeXEngineType {
	return engine.startsWith('busytex-');
}

class LaTeXService {
	private currentEngineType: EngineType = 'pdftex';
	private statusListeners: Set<() => void> = new Set();
	private currentOperationId: string | null = null;
	private compileGeneration = 0;
	private texliveEndpoint = '';
	private successfulEngines=new Map<string,EngineType>();
	private trial:Promise<unknown>=Promise.resolve();

	setTexliveEndpoint(endpoint: string): void {
		this.texliveEndpoint = endpoint;
		swiftLaTeXService.setTexliveEndpoint(endpoint);
	}

	setStoreCache(store: boolean): void {
		swiftLaTeXService.setStoreCache(store);
		busyTexService.setStoreCache(store);
	}

	setStoreWorkingDirectory(store: boolean): void {
		swiftLaTeXService.setStoreWorkingDirectory(store);
		busyTexService.setStoreWorkingDirectory(store);
	}

	setFlattenMainDirectory(flatten: boolean): void {
		swiftLaTeXService.setFlattenMainDirectory(flatten);
	}

	setBusyTeXBundles(bundles: string[]): void {
		busyTexService.setSelectedBundles(bundles);
	}

	setBusyTeXEndpoint(endpoint: string): void {
		busyTexService.setTexliveEndpoint(endpoint);
	}

	getCurrentOperationId(): string | null {
		return this.currentOperationId;
	}

	async isBusyTeXBundleCached(bundleId: string): Promise<boolean> {
		return busyTexService.isBundleCached(bundleId);
	}

	async deleteBusyTeXBundle(bundleId: string): Promise<void> {
		await busyTexService.deleteBundle(bundleId);
	}

	async initialize(engineType: EngineType = 'pdftex'): Promise<void> {
		this.currentEngineType = engineType;
		if (isBusyTeXEngine(engineType)) {
			await busyTexService.initialize(engineType);
		} else {
			await swiftLaTeXService.initialize(engineType);
		}
		this.notifyStatusChange();
	}

	async setEngine(engineType: EngineType): Promise<void> {
		if (this.currentEngineType === engineType) return;
		this.currentEngineType=engineType;
		this.notifyStatusChange();
	}

	getCurrentEngineType(): EngineType {
		return this.currentEngineType;
	}
	getSupportedEngines(): EngineType[] {
		return SUPPORTED_ENGINES;
	}
	getStatus(): string {
		return this.activeEngine().getStatus();
	}
	isReady(): boolean {
		return this.activeEngine().isReady();
	}
	isCompiling(): boolean {
		return this.activeEngine().isCompiling();
	}

	addStatusListener(listener: () => void): () => void {
		this.statusListeners.add(listener);
		const swiftUnsub = swiftLaTeXService.addStatusListener(() =>
			this.notifyStatusChange(),
		);
		const busyUnsub = busyTexService.addStatusListener(() =>
			this.notifyStatusChange(),
		);
		return () => {
			this.statusListeners.delete(listener);
			swiftUnsub();
			busyUnsub();
		};
	}

	async compileLaTeX(
		mainFileName: string,
		fileTree: FileNode[],
		format: string = 'pdf',
		automatic=false,
	): Promise<CompileResult> {
		const generation = ++this.compileGeneration;
		const operationId = `latex-compile-${nanoid()}`;
		this.currentOperationId = operationId;

		try {
      // The engine does one thing at a time.
      await this.trial;
      if(generation!==this.compileGeneration)return this.stoppedCompileResult();
      const activeProject=fileStoreService.getCurrentProjectId();
      await (await import('../components/lab/templateAssets')).ensureTemplateAssets(activeProject);
      if(generation!==this.compileGeneration)return this.stoppedCompileResult();
      if(fileStoreService.getCurrentProjectId()!==activeProject)throw new Error('Project changed while preparing compiler files.');
      const stored=await fileStoreService.getAllFiles(false,false,true);
      const nodes=await this.loadFileContents(stored.length?stored:this.collectAllFiles(fileTree),stored.length>0);
			// Package files kept from earlier compiles say nothing about which engine this report needs.
			const sources=nodes.filter(n=>/\.(tex|ltx|latex|sty|cls)$/i.test(n.path)&&!isTemporaryFile(`/${n.path.replace(/^\/+/,'')}`)).map(n=>({path:n.path,content:typeof n.content==='string'?n.content:new TextDecoder().decode(n.content as ArrayBuffer)}));
			const fingerprint=await sourceFingerprint(mainFileName,nodes);
			const last=await readLastPdf();
			if(generation!==this.compileGeneration)return this.stoppedCompileResult();
			if(stillCurrent(last,fingerprint,this.currentEngineType,automatic)){
				filePathCacheService.setMainFilePath(mainFileName);
				if(last.positions?.length)latexSourceMapService.loadFromBytes(last.positions);
				const log=await this.readLastLog(last.pdf);
				if(activeProject)livePreviewService.compiled(activeProject,mainFileName,last.engine,log,true);
				return {status:0,pdf:last.content,log,errors:countTexErrors(log,sources),engine:last.engine,unchanged:true};
			}
			const key=`${fileStoreService.getCurrentProjectId()}/${mainFileName}`;
			const plan=planEngines(sources,mainFileName,this.currentEngineType,automatic,this.successfulEngines.get(key));
			this.showLoadingNotification(
				t('Compiling {typesetter} to {format}...', {
					typesetter: t('LaTeX'),
					format: format.toUpperCase(),
				}),
				operationId,
				format,
			);
			const result=await executeEnginePlan(plan,async engine=>{
				this.currentEngineType=engine;
				await this.ensureEngineReady(engine,operationId,format);
				if(generation!==this.compileGeneration)return this.stoppedCompileResult();
				return isBusyTeXEngine(engine)?busyTexService.compile(mainFileName,nodes):swiftLaTeXService.compile(mainFileName,nodes);
			},{cancelled:()=>generation!==this.compileGeneration,onAttempt:(engine,index,total)=>{
				this.showLoadingNotification(t('Trying {{engine}} ({{index}}/{{total}})…',{engine:engineName(engine),index,total}),operationId,format);
				document.dispatchEvent(new CustomEvent('aztex-compiler-attempt',{detail:{engine,index,total}}));
			}});
			if(result.status===0&&result.pdf?.length&&result.engine)this.currentEngineType=result.engine as LaTeXEngine;
			if(result.status===0&&result.pdf?.length&&automatic&&plan.reason!=='directive'){
				this.successfulEngines.set(key,this.currentEngineType);if(this.successfulEngines.size>50)this.successfulEngines.delete(this.successfulEngines.keys().next().value!);
			}

			if (generation !== this.compileGeneration) {
				return this.stoppedCompileResult();
			}

			result.errors=countTexErrors(result.log,sources);
			this.reportCompileOutcome(result, operationId, format);
			if(result.status===0&&result.pdf?.length&&activeProject)livePreviewService.compiled(activeProject,mainFileName,this.currentEngineType,result.log,false);
			if(result.status===0&&result.pdf?.length&&isBusyTeXEngine(this.currentEngineType)&&fileStoreService.getCurrentProjectId()===activeProject)
				await saveLastPdf(mainFileName,fingerprint,result,this.currentEngineType,automatic).catch(error=>moduleLog.warn('Could not keep the last PDF:',error));
			return result;
		} catch (error) {
			if (generation !== this.compileGeneration) {
				return this.stoppedCompileResult();
			}

			return this.handleCompileError(
				error,
				this.activeEngine().getStatus(),
				operationId,
				format,
			);
		}
	}

	async clearCacheDirectories(): Promise<void> {
		const operationId = `latex-clear-cache-${nanoid()}`;
		try {
			this.showLoadingNotification(
				t('Clearing {typesetter} cache...', { typesetter: t('LaTeX') }),
				operationId,
			);
			await this.activeEngine().clearCache();
			await forgetLastPdf();
			this.showSuccessNotification(
				t('{typesetter} cache cleared successfully', {
					typesetter: t('LaTeX'),
				}),
				{
					operationId,
					duration: 2000,
				},
			);
		} catch (error) {
			moduleLog.error('Error clearing cache directories:', error);
			this.showErrorNotification(
				t('Failed to clear {typesetter} cache', { typesetter: t('LaTeX') }),
				{
					operationId,
					duration: 3000,
				},
			);
			throw error;
		}
	}

	async clearCacheAndCompile(
		mainFileName: string,
		fileTree: FileNode[],
		format: string = 'pdf',
	): Promise<CompileResult> {
		await this.clearCacheDirectories();
		return this.compileLaTeX(mainFileName, fileTree, format);
	}

	stopCompilation(): void {
		this.compileGeneration += 1;
		this.activeEngine().stopCompilation();
	}

	async exportDocument(
		mainFileName: string,
		fileTree: FileNode[],
		options: {
			engine?: EngineType;
			format?: 'pdf' | 'dvi';
			includeLog?: boolean;
			includeDvi?: boolean;
			includeBbl?: boolean;
			includeWorkDir?: boolean;
		} = {},
	): Promise<void> {
		const targetEngine = options.engine ?? this.currentEngineType;
		const operationId = `latex-export-${nanoid()}`;

		try {
			this.showLoadingNotification(t('Compiling for export...'), operationId);

			if (isBusyTeXEngine(targetEngine)) {
				await this.exportWithBusyTeX(
					targetEngine,
					mainFileName,
					fileTree,
					options,
					operationId,
				);
			} else {
				await this.exportWithSwift(
					targetEngine as SwiftEngineType,
					mainFileName,
					fileTree,
					options,
					operationId,
				);
			}
		} catch (error) {
			this.showErrorNotification(
				`Export error: ${error instanceof Error ? error.message : t('Unknown error')}`,
				{ operationId, duration: 5000 },
			);
			throw error;
		}
	}

	async reinitializeCurrentEngine(): Promise<void> {
		if (isBusyTeXEngine(this.currentEngineType)) {
			busyTexService.terminate();
			await busyTexService.initialize(
				this.currentEngineType as BusyTeXEngineType,
			);
			return;
		}
		try {
			await swiftLaTeXService.reinitialize();
		} catch (error) {
			moduleLog.error('Failed to reinitialize engine:', error);
			throw error;
		}
	}

	dismissCurrentNotification(): void {
		if (this.currentOperationId)
			notificationService.dismiss(this.currentOperationId);
	}

	showLoadingNotification(
		message: string,
		operationId?: string,
		format?: string,
	): void {
		if (this.canNotify('loading', format))
			notificationService.showLoading(message, operationId);
	}

	showSuccessNotification(
		message: string,
		options: LaTeXNotificationOptions = {},
	): void {
		if (this.canNotify('success', options.format))
			notificationService.showSuccess(message, options);
	}

	showErrorNotification(
		message: string,
		options: LaTeXNotificationOptions = {},
	): void {
		if (this.canNotify('error', options.format))
			notificationService.showError(message, options);
	}

	showInfoNotification(
		message: string,
		options: LaTeXNotificationOptions = {},
	): void {
		if (this.canNotify('info', options.format))
			notificationService.showInfo(message, options);
	}

	private activeEngine() {
		return isBusyTeXEngine(this.currentEngineType)
			? busyTexService
			: swiftLaTeXService;
	}

	private async ensureEngineReady(
		engine: EngineType,
		operationId: string,
		format: string,
	): Promise<void> {
		if (isBusyTeXEngine(engine)) {
			if (
				busyTexService.isReady() &&
				busyTexService.getCurrentEngineType() === engine
			)
				return;
			this.showLoadingNotification(
				t('Initializing BusyTeX engine...'),
				operationId,
				format,
			);
			await busyTexService.initialize(engine as BusyTeXEngineType);
			return;
		}
		if (
			swiftLaTeXService.isReady() &&
			swiftLaTeXService.getCurrentEngineType() === engine
		)
			return;
		this.showLoadingNotification(
			t('Initializing SwiftLaTeX engine...'),
			operationId,
			format,
		);
		await swiftLaTeXService.initialize(engine as SwiftEngineType);
	}

  /**
   * Compiles the report with some texts replaced, to see whether a repair works.
   * Nothing is stored and the PDF on screen stays as it is. Gives null when the
   * engine is busy or cannot be used for this.
   */
  async trialCompile(mainFileName:string,texts:ReadonlyMap<string,string>):Promise<CompileResult|null> {
    const engine=this.currentEngineType;
    if(!isBusyTeXEngine(engine)||busyTexService.isCompiling())return null;
    const generation=this.compileGeneration,run=(async()=>{
      const clean=(path:string)=>path.replace(/^\/+/,'');
      const nodes=(await this.loadFileContents(await fileStoreService.getAllFiles(false,false,true),true)).map(node=>{
        const text=texts.get(clean(node.path))??node.content;
        return {...node,path:clean(node.path),content:text===undefined?undefined:stripAnnotations(text)};
      });
      if(!busyTexService.isReady())await busyTexService.initialize(engine);
      if(generation!==this.compileGeneration)return null;
      return busyTeXEngine.compile(mainFileName,nodes,{bibtex:true,makeindex:true,rerun:true,cachedMisses:[]});
    })();
    this.trial=run.catch(()=>null);
    return run;
  }

	private async runCompile(
		engine: EngineType,
		mainFileName: string,
		fileTree: FileNode[],
	): Promise<CompileResult> {
		if (isBusyTeXEngine(engine)) {
			const nodesWithContent = await this.loadFileContents(
				this.collectAllFiles(fileTree),
			);
			return busyTexService.compile(mainFileName, nodesWithContent);
		}
		return swiftLaTeXService.compile(mainFileName, fileTree);
	}

	private async exportWithBusyTeX(
		engine: BusyTeXEngineType,
		mainFileName: string,
		fileTree: FileNode[],
		options: {
			includeLog?: boolean;
			includeBbl?: boolean;
			includeWorkDir?: boolean;
		},
		operationId: string,
	): Promise<void> {
		if (
			!busyTexService.isReady() ||
			busyTexService.getCurrentEngineType() !== engine
		) {
			await busyTexService.initialize(engine);
		}

		const needsWorkDir = !!(options.includeBbl || options.includeWorkDir);
		const originalStoreWorking = busyTexService.getStoreWorkingDirectory();
		if (needsWorkDir) busyTexService.setStoreWorkingDirectory(true);

		try {
			const nodesWithContent = await this.loadFileContents(
				this.collectAllFiles(fileTree),
			);
			const result = await busyTexService.compile(
				mainFileName,
				nodesWithContent,
			);

			if (result.status !== 0 || !result.pdf) {
				this.showErrorNotification(t('Export failed'), {
					operationId,
					duration: 3000,
				});
				return;
			}

			const baseName = this.getBaseName(mainFileName);
			const files: ExportFile[] = [
				{
					content: result.pdf,
					name: `${baseName}.pdf`,
					mimeType: 'application/pdf',
				},
			];

			if (options.includeLog) {
				files.push({
					content: new TextEncoder().encode(result.log),
					name: `${baseName}.log`,
					mimeType: 'text/plain',
				});
			}
			if (options.includeBbl) {
				const bbl = await busyTexService.extractBblFile(mainFileName);
				if (bbl) files.push(bbl);
			}
			if (options.includeWorkDir) {
				files.push(...(await busyTexService.collectStoredWorkFiles()));
			}

			await downloadFiles(files, baseName);
			this.showSuccessNotification(t('Export completed successfully'), {
				operationId,
				duration: 2000,
			});
		} finally {
			if (needsWorkDir) {
				busyTexService.setStoreWorkingDirectory(originalStoreWorking);
				if (!originalStoreWorking)
					await busyTexService.cleanupStoredWorkDirectory();
			}
		}
	}

	private async exportWithSwift(
		engine: SwiftEngineType,
		mainFileName: string,
		fileTree: FileNode[],
		options: {
			format?: 'pdf' | 'dvi';
			includeLog?: boolean;
			includeDvi?: boolean;
			includeBbl?: boolean;
			includeWorkDir?: boolean;
		},
		operationId: string,
	): Promise<void> {
		const result = await swiftLaTeXService.export(mainFileName, fileTree, {
			engine,
			format: options.format,
			includeLog: options.includeLog,
			includeDvi: options.includeDvi,
			includeBbl: options.includeBbl,
			includeWorkDir: options.includeWorkDir,
		});

		if (result.status === 0 && result.files.length > 0) {
			await downloadFiles(result.files, this.getBaseName(mainFileName));
			this.showSuccessNotification(t('Export completed successfully'), {
				operationId,
				duration: 2000,
			});
		} else {
			this.showErrorNotification(t('Export failed'), {
				operationId,
				duration: 3000,
			});
		}
	}

	private notifyStatusChange(): void {
		this.statusListeners.forEach((l) => {
			l();
		});
	}

	private reportCompileOutcome(
		result: CompileResult,
		operationId: string,
		format: string,
	): void {
		const succeeded =
			result.status === 0 && result.pdf && result.pdf.length > 0;
		if (succeeded && (result.errors ?? countTexErrors(result.log))) {
			// The output panel names the errors; a success message would hide them.
			this.showErrorNotification(t('The PDF is ready, but the report has errors'), {
				operationId,
				duration: 5000,
				format,
			});
		} else if (succeeded) {
			this.showSuccessNotification(
				t('{typesetter} {format} compilation completed', {
					typesetter: t('LaTeX'),
					format: format.toUpperCase(),
				}),
				{ operationId, duration: 3000, format },
			);
		} else {
			this.showErrorNotification(
				t('{typesetter} compilation failed', {
					typesetter: t('LaTeX'),
				}),
				{
					operationId,
					duration: 5000,
					format,
				},
			);
		}
	}

	private handleCompileError(
		error: unknown,
		engineStatus: string,
		operationId: string,
		format: string,
	): CompileResult {
		this.showErrorNotification(
			`Compilation error: ${error instanceof Error ? error.message : t('Unknown error')}`,
			{ operationId, duration: 5000, format },
		);
    return {status:-1,log:error instanceof Error?error.message:String(error)};
	}

	private stoppedCompileResult(): CompileResult {
		return {
			pdf: undefined,
			status: -1,
			log: 'Compilation stopped by user.',
		};
	}

	private collectAllFiles(nodes: FileNode[]): FileNode[] {
		const result: FileNode[] = [];
		for (const n of nodes) {
			if (n.type === 'file') result.push(n);
			if (n.children?.length) result.push(...this.collectAllFiles(n.children));
		}
		return result;
	}

  private async loadFileContents(nodes: FileNode[],fresh=false): Promise<FileNode[]> {
		const result: FileNode[] = [];
		for (const node of nodes) {
			try {
        const raw = fresh?node:await fileStoreService.getFile(node.id);
				const file=raw||node;
				if(file.isDeleted)continue;
				const live=file.documentId?collabService.getDocContainer(fileStoreService.getCurrentProjectId(),`yjs_${file.documentId}`)?.doc:undefined;
				if(live)result.push({...file,content:live.getText('codemirror').toString()});
				else if(file.content!==undefined)result.push({...node,...file});
			} catch(error) {if(node.content!==undefined)result.push(node);else throw error;}
		}
		return result;
	}

	private async readLastLog(pdf: string): Promise<string> {
		const file=await fileStoreService.getFileByPath(pdf.replace(/\.pdf$/,'.log'),true).catch(()=>null);
		return typeof file?.content==='string'?file.content:file?.content?new TextDecoder().decode(file.content as ArrayBuffer):'';
	}

	private getBaseName(filePath: string): string {
		const name = filePath.split('/').pop() || filePath;
		return name.includes('.') ? name.split('.').slice(0, -1).join('.') : name;
	}

	private canNotify(
		type: 'loading' | 'success' | 'error' | 'info',
		format?: string,
	): boolean {
		const canvas = format?.toLowerCase().includes('canvas') ?? false;
		return shouldShowNotification(
			canvas ? 'canvas-renderer-notifications' : 'pdf-renderer-notifications',
			type,
			canvas ? 'off' : 'all',
		);
	}
}

export const latexService = new LaTeXService();
