// src/extensions/texlyre-busytex/BusyTeXEngine.ts
import { BusyTexRunner } from 'texlyre-busytex';
import type { FileInput, TexliveRemoteFile } from 'texlyre-busytex';

import { createNamedLogger } from '@/logging';
import type { CompileResult } from '../../types/compilation';
import type { FileNode } from '../../types/files';
import { isTemporaryFile, toArrayBuffer } from '../../utils/fileUtils';

const moduleLog = createNamedLogger('BusyTeXEngine');

export type BusyTeXEngineType =
	| 'busytex-pdftex'
	| 'busytex-xetex'
	| 'busytex-luatex';

/** What the live preview engine answers; see docs/LIVE_ENGINE.md. */
export interface LiveReply {
	ok: boolean;
	reason?: string;
	superseded?: boolean;
	pdf?: Uint8Array;
	pages?: number[] | null;
	pageCount?: number;
	partial?: boolean;
	rerun?: boolean;
	errors?: string[];
	synctex?: Uint8Array;
	timings?: Record<string, number>;
}

const BUSYTEX_CACHE_DIR = '/.texlyre_cache/__btex';
const MISSES_KEY = `${BUSYTEX_CACHE_DIR}/.misses.json`;

const DRIVER_MAP: Record<
	BusyTeXEngineType,
	| 'pdftex_bibtex8'
	| 'xetex_bibtex8_dvipdfmx'
	| 'luahbtex_bibtex8'
	| 'luatex_bibtex8'
> = {
	'busytex-pdftex': 'pdftex_bibtex8',
	'busytex-xetex': 'xetex_bibtex8_dvipdfmx',
	'busytex-luatex': 'luahbtex_bibtex8',
};

export class BusyTeXEngine {
	private runner: BusyTexRunner | null = null;
	private status: 'unloaded' | 'loading' | 'ready' | 'compiling' | 'error' =
		'unloaded';
	private statusListeners: Set<() => void> = new Set();
	private currentEngineType: BusyTeXEngineType = 'busytex-xetex';
	private busytexBasePath = `${__BASE_PATH__}/core/busytex`;
	private texliveEndpoint = '';
	private selectedBundles: string[] = [];
	private useWorker = true;
	private liveWorker: Worker | null = null;
	private liveRequests = 0;
	private compiledFiles: Map<string, string | Uint8Array> | null = null;
	private readonly liveWaiting = new Map<number, (reply: LiveReply) => void>();

	getStatus() {
		return this.status;
	}

	isReady(): boolean {
		return this.status === 'ready';
	}

	isCompiling(): boolean {
		return this.status === 'compiling';
	}

	addStatusListener(listener: () => void): () => void {
		this.statusListeners.add(listener);
		return () => this.statusListeners.delete(listener);
	}

	private setStatus(status: typeof this.status): void {
		this.status = status;
		this.statusListeners.forEach((l) => {
			l();
		});
	}

	setBusytexBasePath(path: string): void {
		this.busytexBasePath = path;
	}

	setTexliveEndpoint(endpoint: string): void {
		this.texliveEndpoint = endpoint;
	}

	setSelectedBundles(bundles: string[]): void {
		const changed =
			JSON.stringify(bundles) !== JSON.stringify(this.selectedBundles);
		this.selectedBundles = bundles;
		if (changed) {
			this.terminate();
		}
	}

	setUseWorker(useWorker: boolean): void {
		if (useWorker !== this.useWorker) {
			this.useWorker = useWorker;
			this.terminate();
		}
	}

	async initialize(
		engineType: BusyTeXEngineType = this.currentEngineType,
	): Promise<void> {
		this.currentEngineType = engineType;

		if (this.runner?.isInitialized()) return;

		this.setStatus('loading');
		try {
			this.runner = new BusyTexRunner({
				busytexBasePath: this.busytexBasePath,
				verbose: false,
				engineMode: 'combined',
				preloadDataPackages: this.selectedBundles,
				catalogDataPackages: [],
				onDownloadProgress: (progress) => {
					document.dispatchEvent(
						new CustomEvent('busytex-download-progress', {
							detail: { percent: progress.percent },
						}),
					);
				},
			});

			await this.runner.initialize(this.useWorker);
			this.setStatus('ready');
		} catch (error) {
			this.setStatus('error');
			throw error;
		}
	}

	async setEngine(engineType: BusyTeXEngineType): Promise<void> {
		this.currentEngineType = engineType;
		if (!this.runner?.isInitialized()) {
			await this.initialize(engineType);
		}
	}

	getCurrentEngineType(): BusyTeXEngineType {
		return this.currentEngineType;
	}

	async compile(
		mainFileName: string,
		fileNodes: FileNode[],
		options: {
			bibtex?: boolean;
			biber?: boolean;
			makeindex?: boolean | null;
			rerun?: boolean;
			remoteEndpoint?: string;
			cachedMisses?: string[];
			projectKey?: string;
		} = {},
	): Promise<CompileResult> {
		if (!this.runner?.isInitialized()) {
			await this.initialize(this.currentEngineType);
		}

		this.setStatus('compiling');

		try {
			const { mainTexPath, files } = this.prepareFiles(mainFileName, fileNodes);
			this.compiledFiles = new Map(
				files.map((file) => [file.path, file.content as string | Uint8Array]),
			);
			if(options.projectKey)files.push({path:'.aztex-project',content:options.projectKey});

			if (options.cachedMisses?.length) {
				await this.runner!.writeTexliveRemoteMisses(options.cachedMisses);
			}

			const result = await this.runner!.compile(
				files,
				mainTexPath,
				options.bibtex ?? null,
				options.biber ?? null,
				options.makeindex ?? null,
				options.rerun ?? null,
				'silent',
				DRIVER_MAP[this.currentEngineType],
				null,
				options.remoteEndpoint || this.texliveEndpoint || undefined,
			);

			await this.runner!.writeTexliveRemoteMisses([]);

			this.setStatus('ready');

			return {
				pdf: result.success ? result.pdf : undefined,
				status: result.exitCode,
				log: result.log,
				artifacts: result.synctex
					? [
							{
								id: 'synctex',
								name: `${mainTexPath.replace(/\.[^.]+$/, '')}.synctex.gz`,
								mimeType: 'application/gzip',
								data: result.synctex,
							},
						]
					: undefined,
			};
		} catch (error) {
			if (this.status !== 'unloaded') {
				this.setStatus('error');
				this.setStatus('ready');
			}
			throw error;
		}
	}

	async readWorkFiles(): Promise<{ [key: string]: ArrayBuffer }> {
		if (!this.runner?.isInitialized()) return {};
		try {
			const files = await this.runner.readProjectFiles();
			const result: { [key: string]: ArrayBuffer } = {};
			for (const f of files) {
				const content = f.content;
				if (typeof content === 'string') {
					result[f.path] = new TextEncoder().encode(content).buffer;
				} else {
					result[f.path] = toArrayBuffer(
						(content as Uint8Array).buffer.slice(
							(content as Uint8Array).byteOffset,
							(content as Uint8Array).byteOffset +
								(content as Uint8Array).byteLength,
						),
					);
				}
			}
			return result;
		} catch {
			return {};
		}
	}

	async readMisses(): Promise<string[]> {
		if (!this.runner?.isInitialized()) return [];
		try {
			const files = await this.runner.readProjectFiles('/tmp/texlive_remote');
			const missesFile = files.find((f) => f.path.endsWith('.misses.json'));
			if (!missesFile) return [];
			const text =
				typeof missesFile.content === 'string'
					? missesFile.content
					: new TextDecoder().decode(missesFile.content as Uint8Array);
			return JSON.parse(text);
		} catch {
			return [];
		}
	}

	async writeMisses(misses: string[]): Promise<void> {
		if (!this.runner?.isInitialized()) return;
		try {
			await this.runner.writeTexliveRemoteMisses(misses);
		} catch {
			// non-fatal empty writes.
		}
	}

	async readRemoteFiles(): Promise<TexliveRemoteFile[]> {
		if (!this.runner?.isInitialized()) return [];
		try {
			const files = await this.runner.readProjectFiles('/tmp/texlive_remote');
			const result: TexliveRemoteFile[] = [];
			for (const f of files) {
				const base = f.path.slice(f.path.lastIndexOf('/') + 1);
				if (base === '.misses.json') continue;
				const content =
					typeof f.content === 'string'
						? new TextEncoder().encode(f.content)
						: (f.content as Uint8Array);
				const match = base.match(/^(\d+)_(.+)$/);
				result.push(
					match
						? { name: match[2], format: Number.parseInt(match[1], 10), content }
						: { name: base, content },
				);
			}
			return result;
		} catch {
			return [];
		}
	}

	async writeRemoteFiles(files: TexliveRemoteFile[]): Promise<void> {
		if (!this.runner?.isInitialized() || !files.length) return;
		try {
			await this.runner.writeTexliveRemoteFiles(files);
		} catch (error) {
			moduleLog.warn('Failed to write remote files:', error);
		}
	}

	/** The files of the last full compile, to tell whether anything changed since. */
	getCompiledFiles() {
		return this.compiledFiles;
	}
	/** One request to the live preview engine, which lives in the same worker. */
	live(request: { type: string; [key: string]: unknown }, limit = 20_000): Promise<LiveReply> {
		const worker = (this.runner as unknown as { worker?: Worker } | null)?.worker;
		if (!worker || !this.runner?.isInitialized()) return Promise.resolve({ ok: false, reason: 'not-started' });
		if (this.liveWorker !== worker) {
			this.liveWorker = worker;
			worker.addEventListener('message', ({ data }) => {
				if (data?.live) this.liveWaiting.get(data.live.id)?.(data.live);
			});
		}
		const id = ++this.liveRequests;
		return new Promise((resolve) => {
			let left = limit;
			// Waiting for a full compile in the same worker does not count.
			const clock = setInterval(() => {
				if (this.status === 'compiling') return;
				left -= 500;
				// Text that never ends keeps TeX busy for ever; only a new worker helps.
				if (left <= 0) {
					finish({ ok: false, reason: 'timeout' });
					this.terminate();
				}
			}, 500);
			const finish = (reply: LiveReply) => {
				clearInterval(clock);
				this.liveWaiting.delete(id);
				resolve(reply);
			};
			this.liveWaiting.set(id, finish);
			worker.postMessage({ live: { id, ...request } });
		});
	}
	private forgetLive(): void {
		this.liveWorker = null;
		for (const finish of [...this.liveWaiting.values()]) finish({ ok: false, reason: 'stopped' });
	}

	stopCompilation(): void {
		if (this.isCompiling() && this.runner) {
			this.runner.terminate();
			this.runner = null;
			this.forgetLive();
			this.setStatus('unloaded');
		}
	}

	terminate(): void {
		if (this.runner) {
			this.runner.terminate();
			this.runner = null;
		}
		this.forgetLive();
		this.setStatus('unloaded');
	}

	prepareFiles(
		mainFileName: string,
		fileNodes: FileNode[],
	): { mainTexPath: string; files: FileInput[] } {
		const normalizedMain = mainFileName.replace(/^\/+/, '');
		const mainDirPrefix = normalizedMain.includes('/')
			? normalizedMain.substring(0, normalizedMain.lastIndexOf('/') + 1)
			: '';
		const mainTexPath = normalizedMain.includes('/')
			? normalizedMain.substring(mainDirPrefix.length)
			: normalizedMain;

		const files: FileInput[] = [];

		for (const node of fileNodes) {
			if (node.type !== 'file' || isTemporaryFile(node.path)) continue;
			if (!node.content) continue;

			const normalized = node.path.replace(/^\/+/, '');
			const targetPath =
				mainDirPrefix && normalized.startsWith(mainDirPrefix)
					? normalized.substring(mainDirPrefix.length)
					: normalized;

			const content =
				node.content instanceof ArrayBuffer
					? new Uint8Array(node.content)
					: (node.content as string | Uint8Array);

			files.push({ path: targetPath, content });
		}

		return { mainTexPath, files };
	}
}

export const busyTeXEngine = new BusyTeXEngine();
export { BUSYTEX_CACHE_DIR, MISSES_KEY };
