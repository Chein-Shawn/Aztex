// Shows edits in the PDF while they are typed. The TeX engine keeps the report as
// it was at \begin{document}, so each edit only typesets the body and converts the
// pages in view. The PDF people download always comes from a full compile.
// The engine side is described in docs/LIVE_ENGINE.md.
import type { FileNode } from '../types/files';
import { busyTeXEngine, type LiveReply } from '../extensions/texlyre-busytex/BusyTeXEngine';
import { busyTexService } from '../extensions/texlyre-busytex/BusyTeXService';
import { collabService } from './CollabService';
import { filePathCacheService } from './FilePathCacheService';
import { fileStoreService } from './FileStoreService';
import { latexSourceMapService } from './LaTeXSourceMapService';

export interface LivePages {
	pdf: Uint8Array;
	/** The page numbers in `pdf`, or null when it holds the whole report. */
	pages: number[] | null;
	pageCount: number;
	/** Grows with each edit; pages of the same version belong together. */
	version: number;
}
/** off: not in use. ready: waiting for edits. held: the text cannot be typeset yet. */
export type LiveState = 'off' | 'starting' | 'ready' | 'updating' | 'shown' | 'held';
type Content = string | Uint8Array;

// The editor itself reports a change about 0.15 s after the last key.
const TYPING = 150;
const AFTER_TYPING = 900;
/** An error that stays this long is no longer a half-typed command. */
const HOLD = 2500;
const LIVE_ENGINES: Record<string, 'xetex' | 'pdftex'> = {
	'busytex-xetex': 'xetex',
	'busytex-pdftex': 'pdftex',
};
const CHOICE = 'aztex-live-preview';

const same = (a: Content | undefined, b: Content) => {
	if (a === b) return true;
	if (a === undefined || typeof a === 'string' || typeof b === 'string' || a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
};
/** Small or metered devices keep the ordinary compile. */
export function deviceCanPreview(): boolean {
	const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
	if ((device.deviceMemory ?? 8) < 4 || device.connection?.saveData) return false;
	return typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse) and (max-width: 820px)').matches;
}

class LivePreviewService {
	private state: LiveState = 'off';
	private target: { project: string; main: string; engine: string } | null = null;
	private prepared = false;
	private starting: Promise<void> | null = null;
	private nodes: FileNode[] | null = null;
	private sent = new Map<string, Content>();
	private usualErrors = 0;
	private exactPages = 0;
	private failures = 0;
	private edits = 0;
	private compiledEdits = 0;
	private version = 0;
	private visible: number[] = [1];
	private covered = new Set<number>();
	private latest: LivePages | null = null;
	private running = false;
	private again = false;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private holdTimer: ReturnType<typeof setTimeout> | undefined;
	private mapTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly stateListeners = new Set<() => void>();
	private readonly pageListeners = new Set<(pages: LivePages | null) => void>();

	constructor() {
		busyTeXEngine.addStatusListener(() => {
			// A stopped engine forgets everything; the next compile starts it again.
			if (busyTeXEngine.getStatus() === 'unloaded') this.forgetEngine();
		});
		document.addEventListener('aztex-compile-start', () => {
			this.compiledEdits = this.edits;
			clearTimeout(this.timer);
		});
		document.addEventListener('aztex-source-changed', (event) => this.edited((event as CustomEvent).detail?.projectId));
		document.addEventListener('file-saved', () => {
			this.nodes = null;
			this.edited();
		});
	}

	isEnabled(): boolean {
		const choice = localStorage.getItem(CHOICE);
		return choice ? choice === 'on' : deviceCanPreview();
	}
	setEnabled(enabled: boolean): void {
		localStorage.setItem(CHOICE, enabled ? 'on' : 'off');
		if (!enabled) {
			this.stop();
			void busyTeXEngine.live({ type: 'release' });
		} else if (this.target) void this.start();
		this.setState(this.state, true);
	}
	getState = (): LiveState => this.state;
	/** Edits appear by themselves, so a full compile can wait for a longer pause. */
	isActive(): boolean {
		return this.prepared && this.state !== 'off';
	}
	subscribe = (listener: () => void): (() => void) => {
		this.stateListeners.add(listener);
		return () => this.stateListeners.delete(listener);
	};
	onPages(listener: (pages: LivePages | null) => void): () => void {
		this.pageListeners.add(listener);
		if (this.latest) listener(this.latest);
		return () => this.pageListeners.delete(listener);
	}

	/** A full compile of this report is on screen, or its saved PDF still is current. */
	compiled(project: string, main: string, engine: string, log: string, unchanged: boolean): void {
		const changed = this.target?.project !== project || this.target.main !== main || this.target.engine !== engine;
		this.target = { project, main, engine };
		if (changed) this.reset();
		this.usualErrors = (log.match(/^! /gm) ?? []).length;
		this.exactPages = Number(/Output written on [^(]*\((\d+) pages?/.exec(log.replace(/\n/g, ''))?.[1] ?? 0);
		this.failures = 0;
		this.latest = null;
		this.covered.clear();
		clearTimeout(this.holdTimer);
		clearTimeout(this.mapTimer);
		if (unchanged) this.publish(null);
		if (this.state !== 'off') this.setState('ready');
		if (!this.isEnabled() || !LIVE_ENGINES[engine]) {
			this.setState('off');
			return;
		}
		if (!this.prepared) this.whenIdle(() => void this.start());
		// Typed while the compile was running, so the new PDF does not have it yet.
		else if (this.edits !== this.compiledEdits) void this.catchUp();
	}
	/** Files were added, renamed or removed. */
	filesChanged(): void {
		this.nodes = null;
		this.edited();
	}
	/** The pages in view, so that only those are converted. */
	see(pages: number[]): void {
		if (!pages.length) return;
		this.visible = pages;
		if (!this.latest || this.running || this.latest.pages === null) return;
		const missing = pages.filter((page) => page <= this.latest!.pageCount && !this.covered.has(page));
		if (missing.length) void this.fetchPages(missing);
	}
	/** On the home page: fetch and start TeX, so that the first report compiles sooner. */
	async getReady(): Promise<void> {
		if (this.target || !deviceCanPreview() || busyTexService.isReady() || busyTexService.isCompiling()) return;
		try {
			await busyTexService.initialize('busytex-xetex');
			if (!this.target && this.isEnabled())
				await busyTeXEngine.live({ type: 'load', wasm: this.wasm() }, 180_000);
		} catch {
			// The report starts it again and says what went wrong.
		}
	}
	/** The report was closed. */
	leave(): void {
		this.target = null;
		this.reset();
		this.setState('off');
	}

	private whenIdle(work: () => void): void {
		const target = this.target;
		const run = () => {
			if (this.target === target) work();
		};
		if (typeof requestIdleCallback === 'function') setTimeout(() => requestIdleCallback(run, { timeout: 3000 }), 600);
		else setTimeout(run, 1200);
	}
	private edited(project?: string): void {
		if (!this.target || (project && project !== this.target.project)) return;
		this.edits++;
		if (this.prepared && this.state !== 'off') this.schedule(TYPING);
	}
	private schedule(delay: number, full = false): void {
		clearTimeout(this.timer);
		clearTimeout(this.holdTimer);
		this.timer = setTimeout(() => void this.update(full), delay);
	}
	/** Saving a file counts as an edit too, so look whether the text really is newer. */
	private async catchUp(): Promise<void> {
		const { target } = this;
		const compiled = busyTeXEngine.getCompiledFiles();
		const { files } = await this.collect();
		if (this.target !== target) return;
		const newer =
			!compiled ||
			files.some((file) => file.path !== '.aztex-project' && !same(compiled.get(file.path), file.contents));
		if (newer) this.schedule(0, true);
	}
	private forgetEngine(): void {
		this.prepared = false;
		this.starting = null;
		this.sent.clear();
		if (this.state !== 'off') this.setState('off');
	}
	private reset(): void {
		this.forgetEngine();
		this.nodes = null;
		this.latest = null;
		this.covered.clear();
		clearTimeout(this.timer);
		clearTimeout(this.holdTimer);
		clearTimeout(this.mapTimer);
	}
	private stop(): void {
		const shown = this.latest;
		this.reset();
		if (shown) this.publish(null);
	}
	private setState(state: LiveState, always = false): void {
		if (this.state === state && !always) return;
		this.state = state;
		for (const listener of this.stateListeners) listener();
	}
	private publish(pages: LivePages | null): void {
		for (const listener of this.pageListeners) listener(pages);
	}

	private async collect(): Promise<{ files: { path: string; contents: Content }[]; main: string }> {
		const { project, main } = this.target!;
		this.nodes ??= (await fileStoreService.getAllFiles(false, false, true)).filter(
			(node) => node.type === 'file' && !node.isDeleted && node.content !== undefined,
		);
		const current = this.nodes.map((node) => {
			const open = node.documentId
				? collabService.getDocContainer(project, `yjs_${node.documentId}`)?.doc
				: undefined;
			return open ? { ...node, content: open.getText('codemirror').toString() } : node;
		});
		const { mainTexPath, files } = busyTexService.engineFiles(main, current);
		return {
			main: mainTexPath,
			files: [
				...files.map((file) => ({ path: file.path, contents: file.content as Content })),
				{ path: '.aztex-project', contents: project },
			],
		};
	}
	private remember(files: { path: string; contents: Content }[]): void {
		this.sent = new Map(files.map((file) => [file.path, file.contents]));
	}
	private wasm(): string {
		return new URL(`${__BASE_PATH__}/core/busytex/busytex-live.wasm`, location.href).href;
	}
	private request() {
		return {
			engine: LIVE_ENGINES[this.target!.engine],
			wasm: this.wasm(),
			remote_endpoint: busyTexService.getTexliveEndpoint() || undefined,
		};
	}

	private start(): Promise<void> {
		this.starting ??= this.prepare().finally(() => {
			this.starting = null;
		});
		return this.starting;
	}
	private async prepare(): Promise<void> {
		const target = this.target;
		if (!target || this.prepared || busyTexService.isCompiling()) return;
		const current = () => this.target === target && this.isEnabled();
		this.setState('starting');
		try {
			if (!busyTexService.isReady()) {
				await busyTexService.initialize(target.engine as 'busytex-xetex');
				await busyTexService.restoreDownloads();
			}
			if (!current()) return;
			const extra = this.request();
			// The download comes first and on its own, so a compile never waits for it.
			await busyTeXEngine.live({ type: 'load', wasm: extra.wasm }, 180_000);
			if (!current()) return;
			const { files, main } = await this.collect();
			if (!current()) return;
			const edits = this.edits;
			const reply = await busyTeXEngine.live({ type: 'prepare', files, main, ...extra }, 60_000);
			if (!current()) return;
			if (!reply.ok && reply.reason !== 'cannot-pause') {
				this.setState('off');
				return;
			}
			this.remember(files);
			this.usualErrors = Math.max(this.usualErrors, reply.errors?.length ?? 0);
			this.prepared = true;
			this.setState('ready');
			void busyTexService.dropOldData();
			if (this.edits !== edits || this.edits !== this.compiledEdits) void this.catchUp();
		} catch {
			if (this.target === target) this.setState('off');
		}
	}

	private async update(full: boolean): Promise<void> {
		if (!this.target || !this.prepared) return;
		if (this.running) {
			this.again = true;
			return;
		}
		const target = this.target;
		const edits = this.edits;
		this.running = true;
		try {
			const { files, main } = await this.collect();
			const paths = new Set(files.map((file) => file.path));
			const changes = files.filter((file) => !same(this.sent.get(file.path), file.contents));
			const removed = [...this.sent.keys()].filter((path) => !paths.has(path));
			if (!changes.length && !removed.length && !full) return;
			this.setState('updating');
			const reply = await busyTeXEngine.live(
				{ type: 'preview', main, changes, removed, pages: this.visible, full, ...this.request() },
				20_000,
			);
			if (this.target !== target) return;
			if (!reply.ok && (reply.reason === 'stopped' || reply.reason === 'timeout' || reply.reason === 'not-started')) return;
			this.remember(files);
			if (!reply.ok || !reply.pdf) {
				if (reply.superseded) return;
				this.setState('held');
				// Something this engine cannot do: leave it to the ordinary compile.
				if (reply.reason === 'failed' && ++this.failures >= 3) this.stop();
				return;
			}
			this.failures = 0;
			if ((reply.errors?.length ?? 0) > this.usualErrors) {
				// Probably half a command: keep the last good page for a moment.
				this.setState('held');
				this.holdTimer = setTimeout(() => {
					if (this.edits !== edits || this.target !== target) return;
					this.show(reply);
					this.setState('held');
				}, HOLD);
				return;
			}
			this.show(reply);
			if ((reply.partial || reply.rerun) && !full && this.edits === edits) this.schedule(AFTER_TYPING, true);
		} catch {
			this.setState('ready');
		} finally {
			this.running = false;
			if (this.again) {
				this.again = false;
				this.schedule(0);
			} else this.see(this.visible);
		}
	}
	private show(reply: LiveReply): void {
		this.version++;
		this.covered = new Set(reply.pages ?? []);
		this.latest = { pdf: reply.pdf!, pages: reply.pages ?? null, pageCount: reply.pageCount ?? 1, version: this.version };
		this.setState('shown');
		this.publish(this.latest);
		this.makeRoom(this.latest.pageCount);
		// Reading the positions of a long report takes a while; do it after typing.
		clearTimeout(this.mapTimer);
		const { synctex } = reply;
		const { version } = this;
		if (synctex)
			this.mapTimer = setTimeout(() => {
				if (this.version !== version || !this.target) return;
				filePathCacheService.setMainFilePath(this.target.main);
				latexSourceMapService.loadFromBytes(synctex);
			}, 500);
	}
	/** A page that did not exist before has no place in the PDF on screen yet. */
	private makeRoom(pageCount: number): void {
		const { edits, target } = this;
		if (!this.exactPages || pageCount <= this.exactPages) return;
		setTimeout(() => {
			if (this.edits === edits && this.target === target)
				document.dispatchEvent(new CustomEvent('trigger-compile', { detail: { queue: true } }));
		}, 1000);
	}
	private async fetchPages(pages: number[]): Promise<void> {
		const { version } = this;
		for (const page of pages) this.covered.add(page);
		const reply = await busyTeXEngine.live({ type: 'pages', pages }, 20_000);
		if (this.version !== version || !this.latest) return;
		if (!reply.ok || !reply.pdf) {
			for (const page of pages) this.covered.delete(page);
			return;
		}
		this.publish({ pdf: reply.pdf, pages: reply.pages ?? null, pageCount: this.latest.pageCount, version });
	}
}

export const livePreviewService = new LivePreviewService();
