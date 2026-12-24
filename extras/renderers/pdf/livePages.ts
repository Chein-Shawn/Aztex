// Puts freshly typeset pages on top of the ones PDF.js shows, without touching its
// scroll position. A page is drawn out of sight first and then swapped in, so the
// reader never sees an empty page.
import * as pdfjs from 'pdfjs-dist';

export interface LiveUpdate {
	pdf: Uint8Array;
	pages: number[] | null;
	pageCount: number;
	version: number;
}
interface Source {
	document: any;
	/** Position of the page inside `document`, from 1. */
	index: number;
	version: number;
}
type Options = { cMapUrl: string };

// One worker for all previews: starting a new one takes longer than drawing a page.
let worker: any;
/** Has the worker running before the first edit needs it. */
export const warmUp = () => {
	worker ??= new (pdfjs as any).PDFWorker({ name: 'aztex-live' });
	return worker;
};
const open = (data: Uint8Array, options: Options) => {
	return pdfjs.getDocument({ data: data.slice(), worker: warmUp(), cMapUrl: options.cMapUrl, cMapPacked: true, useSystemFonts: true }).promise;
};

export class LivePages {
	private readonly sources = new Map<number, Source>();
	private readonly drawn = new Map<number, { key: string; layer: HTMLElement }>();
	private readonly documents = new Set<any>();
	private readonly turns = new Map<number, number>();
	private pageCount = 0;
	private newest = 0;
	private closed = false;

	constructor(
		private readonly viewer: () => any,
		private readonly options: Options,
	) {}

	async show(update: LiveUpdate | null): Promise<void> {
		if (!update) {
			this.clear();
			return;
		}
		this.newest = Math.max(this.newest, update.version);
		const document = await open(update.pdf, this.options);
		if (this.closed || update.version < this.newest) {
			void document.loadingTask.destroy();
			return;
		}
		this.documents.add(document);
		this.pageCount = update.pageCount;
		const pages = update.pages ?? Array.from({ length: document.numPages }, (_, index) => index + 1);
		pages.forEach((page, index) => this.sources.set(page, { document, index: index + 1, version: update.version }));
		this.fitPageCount();
		await Promise.all(this.inView().map((page) => this.draw(page)));
		this.release();
	}
	/** PDF.js drew this page again, for example after zooming, and dropped the layer. */
	redraw(page: number): void {
		if (this.sources.has(page)) void this.draw(page);
	}
	inView(): number[] {
		const viewer = this.viewer();
		const shown = viewer?._getVisiblePages?.()?.views?.map((view: { id: number }) => view.id) as number[] | undefined;
		return shown?.length ? shown : [viewer?.currentPageNumber ?? 1];
	}
	clear(): void {
		this.newest++;
		for (const { layer } of this.drawn.values()) layer.remove();
		for (const div of this.viewer()?.viewer?.querySelectorAll('.az-live') ?? []) div.classList.remove('az-live');
		for (const div of this.viewer()?.viewer?.querySelectorAll('.az-live-gone') ?? []) div.classList.remove('az-live-gone');
		this.drawn.clear();
		this.sources.clear();
		this.release();
	}
	close(): void {
		this.closed = true;
		this.clear();
	}

	/** Pages that no longer exist disappear; new ones wait for the full compile. */
	private fitPageCount(): void {
		for (const view of this.viewer()?._pages ?? []) view.div?.classList.toggle('az-live-gone', view.id > this.pageCount);
	}
	private release(): void {
		const used = new Set([...this.sources.values()].map((source) => source.document));
		for (const document of this.documents)
			if (!used.has(document)) {
				this.documents.delete(document);
				void document.loadingTask.destroy();
			}
	}
	private async draw(page: number): Promise<void> {
		const source = this.sources.get(page);
		const view = this.viewer()?._pages?.[page - 1];
		if (!source || !view?.div) return;
		const scale = view.viewport.scale;
		const key = `${source.version} ${scale} ${devicePixelRatio}`;
		const before = this.drawn.get(page);
		if (before?.key === key) {
			if (before.layer.parentNode !== view.div) this.place(view.div, before.layer);
			return;
		}
		const turn = (this.turns.get(page) ?? 0) + 1;
		this.turns.set(page, turn);
		try {
			const pdfPage = await source.document.getPage(source.index);
			const viewport = pdfPage.getViewport({ scale });
			const layer = document.createElement('div');
			layer.className = 'az-live-page';
			const canvas = document.createElement('canvas');
			const density = Math.min(devicePixelRatio || 1, Math.sqrt(2 ** 24 / (viewport.width * viewport.height)));
			canvas.width = Math.floor(viewport.width * density);
			canvas.height = Math.floor(viewport.height * density);
			const text = document.createElement('div');
			text.className = 'textLayer';
			layer.append(canvas, text);
			await pdfPage.render({ canvas, viewport, transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0] } as any).promise;
			if (this.closed || this.turns.get(page) !== turn || this.sources.get(page) !== source) return;
			before?.layer.remove();
			this.place(view.div, layer);
			this.drawn.set(page, { key, layer });
			// Lets the reader select words and jump from them to the source.
			await new pdfjs.TextLayer({ textContentSource: pdfPage.streamTextContent(), container: text, viewport }).render();
		} catch (error) {
			if (!this.closed) console.warn('Live preview: page not drawn', error);
		}
	}
	private place(div: HTMLElement, layer: HTMLElement): void {
		div.append(layer);
		div.classList.add('az-live');
	}
}

/** A picture of what is on screen, kept in front while another PDF is loaded. */
export function holdPicture(container: HTMLElement): () => void {
	const frame = container.getBoundingClientRect();
	const parent = container.parentElement;
	if (!parent || !frame.width) return () => {};
	const cover = document.createElement('div');
	cover.className = 'az-pdf-hold';
	cover.setAttribute('aria-hidden', 'true');
	for (const canvas of container.querySelectorAll<HTMLCanvasElement>('.page canvas')) {
		const box = canvas.getBoundingClientRect();
		if (box.bottom < frame.top || box.top > frame.bottom || !canvas.width || !box.width) continue;
		const copy = document.createElement('canvas');
		copy.width = canvas.width;
		copy.height = canvas.height;
		copy.getContext('2d')?.drawImage(canvas, 0, 0);
		copy.style.cssText = `left:${box.left - frame.left}px;top:${box.top - frame.top}px;width:${box.width}px;height:${box.height}px`;
		cover.append(copy);
	}
	if (!cover.childElementCount) return () => {};
	parent.append(cover);
	const remove = () => {
		clearTimeout(limit);
		cover.remove();
	};
	const limit = setTimeout(remove, 2500);
	return remove;
}
