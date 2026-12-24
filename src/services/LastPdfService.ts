// Keeps what is needed to show the last PDF, with click-to-jump, the moment a
// report opens, and to tell whether the source has changed since it was made.
import { nanoid } from 'nanoid';
import type { CompileResult } from '../types/compilation';
import type { FileNode } from '../types/files';
import { stripAnnotations } from '../utils/fileCommentUtils';
import { isTemporaryFile, toArrayBuffer } from '../utils/fileUtils';
import { fileStoreService } from './FileStoreService';

const DIRECTORY = '/.texlyre_src/__output';
const RECORD = `${DIRECTORY}/.last-pdf.json`;
const POSITIONS = `${DIRECTORY}/.last-pdf.synctex.gz`;

export interface LastPdfRecord {
	main: string;
	pdf: string;
	bytes: number;
	fingerprint: string;
	engine: string;
	automatic: boolean;
	// \today makes yesterday's PDF out of date even when nothing was edited.
	day: string;
}
export interface LastPdf extends LastPdfRecord {
	content: Uint8Array;
	positions?: Uint8Array;
}

const bytesOf = (content: FileNode['content']): Uint8Array<ArrayBuffer> =>
	typeof content === 'string'
		? new TextEncoder().encode(content)
		: new Uint8Array(content as ArrayBuffer);
const hex = async (bytes: Uint8Array<ArrayBuffer>) =>
	[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
		.map((value) => value.toString(16).padStart(2, '0'))
		.join('');
const today = () => new Date().toDateString();

export async function sourceFingerprint(
	main: string,
	nodes: FileNode[],
): Promise<string> {
	const files = nodes.filter(
		(node) =>
			node.type === 'file' &&
			node.content !== undefined &&
			!isTemporaryFile(node.path),
	);
	const lines = await Promise.all(
		files.map(
			async (node) =>
				`${node.path.replace(/^\/+/, '')} ${await hex(bytesOf(typeof node.content === 'string' ? (stripAnnotations(node.content) as string) : node.content))}`,
		),
	);
	return hex(
		new TextEncoder().encode([main, ...lines.sort()].join('\n')),
	);
}

const read = async (path: string) => {
	const file = await fileStoreService.getFileByPath(path, true);
	return file && !file.isDeleted && file.content !== undefined
		? bytesOf(file.content)
		: null;
};
const node = (path: string, bytes: Uint8Array): FileNode => ({
	id: nanoid(),
	name: path.split('/').pop()!,
	path,
	type: 'file',
	content: toArrayBuffer(bytes),
	lastModified: Date.now(),
	size: bytes.length,
	mimeType: 'application/octet-stream',
	isBinary: true,
	excludeFromSync: true,
	isDeleted: false,
});

export async function readLastPdf(): Promise<LastPdf | null> {
	try {
		const saved = await read(RECORD);
		if (!saved) return null;
		const record = JSON.parse(new TextDecoder().decode(saved)) as LastPdfRecord;
		const content = await read(record.pdf);
		// The PDF and this record are written separately; a mismatch means one is old.
		if (!content || content.length !== record.bytes) return null;
		return { ...record, content, positions: (await read(POSITIONS)) ?? undefined };
	} catch {
		return null;
	}
}

export async function saveLastPdf(
	main: string,
	fingerprint: string,
	result: CompileResult,
	engine: string,
	automatic: boolean,
): Promise<void> {
	if (!result.pdf?.length) return;
	const base = main.split('/').pop()!.replace(/\.[^.]+$/, '');
	const pdf = `${DIRECTORY}/${base}.pdf`;
	const record: LastPdfRecord = {
		main,
		pdf,
		bytes: result.pdf.length,
		fingerprint,
		engine,
		automatic,
		day: today(),
	};
	const positions = result.artifacts?.find((item) => item.id === 'synctex');
	await storeLastPdf(record, result.pdf, positions?.data);
}

export async function storeLastPdf(
	record: LastPdfRecord,
	content: Uint8Array,
	positions?: Uint8Array,
): Promise<void> {
	// The record may come from a backup, so it does not choose where to write.
	const name = record.pdf.split('/').pop() || 'main.pdf';
	const pdf = `${DIRECTORY}/${name.endsWith('.pdf') ? name : 'main.pdf'}`;
	await fileStoreService.batchStoreFiles(
		[
			node(pdf, content),
			node(POSITIONS, positions ?? new Uint8Array()),
			node(
				RECORD,
				new TextEncoder().encode(
					JSON.stringify({ ...record, pdf, bytes: content.length }),
				),
			),
		],
		{ showConflictDialog: false },
	);
	void keepPicture(record.main, content);
}

// The home page shows this report by its first page.
async function keepPicture(main: string, pdf: Uint8Array): Promise<void> {
	try {
		const project = fileStoreService.getCurrentProjectId();
		if (!project) return;
		const [{ rememberPage }, { repositoryName }, source] = await Promise.all([
			import('../components/lab/reportThumbnails'),
			import('../components/lab/cloudRuntime'),
			read(`/${main.replace(/^\/+/, '')}`),
		]);
		await rememberPage(
			repositoryName(project) || project,
			pdf,
			source ? new TextDecoder().decode(source) : '',
		);
	} catch {
		// Only a picture; the report itself is saved.
	}
}

export async function forgetLastPdf(): Promise<void> {
	if (await read(RECORD))
		await fileStoreService.batchStoreFiles(
			[node(RECORD, new TextEncoder().encode('null'))],
			{ showConflictDialog: false },
		);
}

// Nothing that affects the PDF has changed, so making it again gives the same one.
export const stillCurrent = (
	last: LastPdf | null,
	fingerprint: string,
	engine: string,
	automatic: boolean,
): last is LastPdf =>
	Boolean(last) &&
	last!.fingerprint === fingerprint &&
	last!.day === today() &&
	(automatic ? last!.automatic : last!.engine === engine);
