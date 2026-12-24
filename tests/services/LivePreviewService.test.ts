/** @jest-environment jsdom */
const mockLive = jest.fn();
let mockStatus = 'ready';
const mockListeners: (() => void)[] = [];
let mockCompiled: Map<string, string> | null = null;
let mockText = 'one';
jest.mock('../../src/extensions/texlyre-busytex/BusyTeXEngine', () => ({
	busyTeXEngine: {
		live: (...args: unknown[]) => mockLive(...args),
		addStatusListener: (listener: () => void) => mockListeners.push(listener),
		getStatus: () => mockStatus,
		getCompiledFiles: () => mockCompiled,
	},
}));
jest.mock('../../src/extensions/texlyre-busytex/BusyTeXService', () => ({
	busyTexService: {
		isReady: () => true,
		isCompiling: () => false,
		dropOldData: jest.fn(),
		getTexliveEndpoint: () => '',
		engineFiles: (main: string, nodes: any[]) => ({ mainTexPath: main, files: nodes.map((n) => ({ path: n.path, content: n.content })) }),
	},
}));
jest.mock('../../src/services/CollabService', () => ({
	collabService: { getDocContainer: () => ({ doc: { getText: () => ({ toString: () => mockText }) } }) },
}));
jest.mock('../../src/services/FileStoreService', () => ({
	fileStoreService: {
		getAllFiles: async () => [
			{ type: 'file', path: 'main.tex', documentId: 'main', content: 'old' },
			{ type: 'file', path: 'refs.bib', content: '@book{a}' },
		],
	},
}));
const mockLoadMap = jest.fn();
jest.mock('../../src/services/LaTeXSourceMapService', () => ({ latexSourceMapService: { loadFromBytes: mockLoadMap } }));
jest.mock('../../src/services/FilePathCacheService', () => ({ filePathCacheService: { setMainFilePath: jest.fn() } }));
(globalThis as any).__BASE_PATH__ = '';
import { livePreviewService as service, type LivePages } from '../../src/services/LivePreviewService';

const reply = (more = {}) => ({ ok: true, pdf: new Uint8Array([1]), pages: [2], pageCount: 5, errors: [], ...more });
const sentOf = (type: string) => mockLive.mock.calls.map(([request]) => request).filter((request) => request.type === type);
const edit = (text: string) => {
	mockText = text;
	document.dispatchEvent(new CustomEvent('aztex-source-changed', { detail: { projectId: 'p' } }));
};
const seen: (LivePages | null)[] = [];
service.onPages((pages) => seen.push(pages));

beforeEach(async () => {
	jest.useFakeTimers();
	mockLive.mockReset().mockImplementation(async (request) => (request.type === 'preview' ? reply() : { ok: true, errors: [] }));
	localStorage.setItem('aztex-live-preview', 'on');
	mockText = 'one';
	mockCompiled = new Map([['main.tex', 'one'], ['refs.bib', '@book{a}']]);
	service.leave();
	document.dispatchEvent(new CustomEvent('aztex-compile-start'));
	service.compiled('p', 'main.tex', 'busytex-xetex', '', false);
	await jest.advanceTimersByTimeAsync(4000);
	seen.length = 0;
});
afterEach(() => jest.useRealTimers());

test('prepares after a compile, then sends only what changed for the pages in view', async () => {
	expect(sentOf('prepare')[0].files.map((f: any) => f.path)).toEqual(['main.tex', 'refs.bib', '.aztex-project']);
	expect(service.getState()).toBe('ready');
	service.see([2]);
	edit('two');
	await jest.advanceTimersByTimeAsync(400);
	expect(sentOf('preview')).toHaveLength(1);
	expect(sentOf('preview')[0]).toMatchObject({ changes: [{ path: 'main.tex', contents: 'two' }], removed: [], pages: [2], full: false });
	expect(seen).toMatchObject([{ pages: [2], pageCount: 5 }]);
	expect(service.getState()).toBe('shown');
});
test('edits of another report, and saves that change nothing, start no preview', async () => {
	document.dispatchEvent(new CustomEvent('aztex-source-changed', { detail: { projectId: 'other' } }));
	document.dispatchEvent(new CustomEvent('file-saved'));
	await jest.advanceTimersByTimeAsync(1000);
	expect(sentOf('preview')).toHaveLength(0);
	document.dispatchEvent(new CustomEvent('aztex-compile-start'));
	document.dispatchEvent(new CustomEvent('file-saved'));
	service.compiled('p', 'main.tex', 'busytex-xetex', '', false);
	await jest.advanceTimersByTimeAsync(1000);
	expect(sentOf('preview')).toHaveLength(0);
	expect(service.getState()).toBe('ready');
});
test('text typed while the compile ran is shown on top of its result', async () => {
	document.dispatchEvent(new CustomEvent('aztex-compile-start'));
	edit('newer');
	service.compiled('p', 'main.tex', 'busytex-xetex', '', false);
	await jest.advanceTimersByTimeAsync(1000);
	expect(sentOf('preview').at(-1)).toMatchObject({ full: true });
	expect(service.getState()).toBe('shown');
});
test('a half-typed command keeps the last good page, and a lasting error is shown', async () => {
	mockLive.mockImplementation(async () => reply({ errors: ['! Missing }'] }));
	edit('\\textbf{');
	await jest.advanceTimersByTimeAsync(1000);
	expect(service.getState()).toBe('held');
	expect(seen).toHaveLength(0);
	await jest.advanceTimersByTimeAsync(3000);
	expect(seen).toHaveLength(1);
	expect(service.getState()).toBe('held');
});
test('errors the report already had do not hold the preview back', async () => {
	service.compiled('p', 'main.tex', 'busytex-xetex', '! Old error.\n', false);
	mockLive.mockImplementation(async () => reply({ errors: ['! Old error.'] }));
	edit('two');
	await jest.advanceTimersByTimeAsync(400);
	expect(service.getState()).toBe('shown');
});
test('scrolling asks for the pages that were not made yet, once', async () => {
	service.see([2]);
	edit('two');
	await jest.advanceTimersByTimeAsync(400);
	mockLive.mockImplementation(async (request) => reply({ pages: request.pages }));
	service.see([3, 4]);
	service.see([3, 4]);
	await jest.advanceTimersByTimeAsync(10);
	expect(sentOf('pages')).toMatchObject([{ pages: [3, 4] }]);
	expect(seen.at(-1)).toMatchObject({ pages: [3, 4] });
});
test('a stopped engine turns the preview off until the next compile', async () => {
	mockStatus = 'unloaded';
	for (const listener of mockListeners) listener();
	mockStatus = 'ready';
	expect(service.getState()).toBe('off');
	expect(service.isActive()).toBe(false);
	service.compiled('p', 'main.tex', 'busytex-xetex', '', false);
	await jest.advanceTimersByTimeAsync(4000);
	expect(service.isActive()).toBe(true);
});
test('LuaLaTeX and a reader who switched it off keep the ordinary compile', async () => {
	service.leave();
	mockLive.mockClear();
	service.compiled('p', 'main.tex', 'busytex-luatex', '', false);
	await jest.advanceTimersByTimeAsync(4000);
	service.setEnabled(false);
	service.compiled('p', 'main.tex', 'busytex-xetex', '', false);
	await jest.advanceTimersByTimeAsync(4000);
	expect(sentOf('prepare')).toHaveLength(0);
	expect(service.getState()).toBe('off');
});
