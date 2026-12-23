// src/utils/latexSynctexParser.ts
import { inflate } from 'pako';

import type {
	SourceMapData,
	SourceMapForwardResult,
	SourceMapReverseResult,
} from '../types/sourceMap';

// TeX measures 72.27 points to the inch, a PDF page 72.
const SP_TO_PT = 72 / 72.27 / 65536;
const CONTAINER_HEIGHT_LINE_MULTIPLE = 16;
const FALLBACK_VERTICAL_LINE_TOLERANCE = 1.5;

interface Box {
	page: number;
	file: string;
	line: number;
	column: number;
	x: number;
	y: number;
	width: number;
	height: number;
	depth: number;
	isVbox: boolean;
	// Spaces and other marks inside this line of text. A paragraph's own box only
	// knows where the paragraph ends; these know the line each word came from.
	marks: { file: string; line: number; x: number; word: boolean }[];
}

interface Index {
	byFileLine: Map<string, Box[]>;
	byMark: Map<string, Set<Box>>;
	byPage: Map<number, Box[]>;
	// Where TeX's own origin sits on the page. XeLaTeX records a margin of one
	// inch here; pdfLaTeX records none.
	left: number;
	top: number;
}

const decode = (bytes: Uint8Array): string => {
	const gzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
	return new TextDecoder('utf-8').decode(gzip ? inflate(bytes) : bytes);
};

const normalize = (file: string): string =>
	file.replace(/^\.?\/+/, '').replace(/^_+/, '');

const parseRecord = (
	line: string,
): {
	tag: number;
	line: number;
	column: number;
	x: number;
	y: number;
	width: number;
	height: number;
	depth: number;
} | null => {
	const colon = line.indexOf(':');
	if (colon === -1) return null;

	const prefix = line.substring(1, colon).split(',');
	const tag = Number.parseInt(prefix[0], 10);
	const lineNum = Number.parseInt(prefix[1], 10);
	if (Number.isNaN(tag) || Number.isNaN(lineNum)) return null;

	const rest = line.substring(colon + 1).split(/[,:]/);
	const x = Number.parseInt(rest[0], 10);
	const y = Number.parseInt(rest[1], 10);
	if (Number.isNaN(x) || Number.isNaN(y)) return null;

	return {
		tag,
		line: lineNum,
		column: prefix.length > 2 ? Number.parseInt(prefix[2], 10) : -1,
		x,
		y,
		width: Number.parseInt(rest[2], 10) || 0,
		height: Number.parseInt(rest[3], 10) || 0,
		depth: Number.parseInt(rest[4], 10) || 0,
	};
};

const buildIndex = (text: string): Index => {
	const inputs = new Map<number, string>();
	const byFileLine = new Map<string, Box[]>();
	const byPage = new Map<number, Box[]>();
	const byMark = new Map<string, Set<Box>>();
	const open: (Box | null)[] = [];
	let page = 0;
	let inContent = false;
	let rootPrefix = '';
	let left = 0;
	let top = 0;

	const toRootRelative = (file: string): string => {
		const path = file.replace(/\/\.\//g, '/');
		return rootPrefix && path.startsWith(rootPrefix)
			? path.substring(rootPrefix.length)
			: path;
	};

	for (const raw of text.split('\n')) {
		if (!raw) continue;

		if (raw.startsWith('Input:')) {
			const parts = raw.substring(6).split(':');
			const tag = Number.parseInt(parts[0], 10);
			if (parts.length >= 2 && !Number.isNaN(tag)) {
				inputs.set(tag, parts.slice(1).join(':').trim());
			}
			continue;
		}

		if (!inContent) {
			const margin = raw.match(/^([XY]) Offset:(-?\d+)/);
			if (margin) {
				if (margin[1] === 'X') left = Number(margin[2]) * SP_TO_PT;
				else top = Number(margin[2]) * SP_TO_PT;
				continue;
			}
			if (raw === 'Content:') {
				inContent = true;
				const main = (inputs.get(1) ?? '').replace(/\/\.\//g, '/');
				rootPrefix = main.substring(0, main.lastIndexOf('/') + 1);
			}
			continue;
		}

		if (raw.startsWith('Postamble:')) break;

		const kind = raw[0];

		if (kind === '{') {
			const n = Number.parseInt(raw.substring(1), 10);
			if (!Number.isNaN(n)) {
				page = n;
				if (!byPage.has(page)) byPage.set(page, []);
			}
			continue;
		}

		if (kind === '}') {
			page = 0;
			continue;
		}

		if (kind === ')') {
			open.pop();
			continue;
		}
		if (kind === 'x' || kind === 'k' || kind === 'g' || kind === '$') {
			const box = open[open.length - 1];
			const mark = box ? parseRecord(raw) : null;
			const input = mark && inputs.get(mark.tag);
			if (box && mark && input) {
				const file = toRootRelative(input);
				box.marks.push({
					file,
					line: mark.line,
					x: mark.x * SP_TO_PT,
					word: kind === 'x' || kind === '$',
				});
				const key = `${file}:${mark.line}`;
				if (!byMark.has(key)) byMark.set(key, new Set());
				byMark.get(key)?.add(box);
			}
			continue;
		}
		if (kind !== 'h' && kind !== '[' && kind !== '(' && kind !== 'r') continue;
		if (kind === '(') open.push(null);

		const fields = parseRecord(raw);
		if (!fields) continue;

		const input = inputs.get(fields.tag);
		if (!input || page === 0) continue;

		const file = toRootRelative(input);

		const key = `${file}:${fields.line}`;

		if (kind === 'r') {
			const list = byFileLine.get(key);
			const last = list?.[list.length - 1];
			if (last && last.width === 0) {
				last.width = fields.width * SP_TO_PT;
				if (last.height === 0) last.height = fields.height * SP_TO_PT;
				if (last.depth === 0) last.depth = fields.depth * SP_TO_PT;
			}
			continue;
		}

		const box: Box = {
			page,
			file,
			line: fields.line,
			column: fields.column,
			x: fields.x * SP_TO_PT,
			y: fields.y * SP_TO_PT,
			width: fields.width * SP_TO_PT,
			height: fields.height * SP_TO_PT,
			depth: fields.depth * SP_TO_PT,
			isVbox: kind === '[',
			marks: [],
		};
		if (kind === '(') open[open.length - 1] = box;

		const list = byFileLine.get(key);
		if (list) list.push(box);
		else byFileLine.set(key, [box]);

		byPage.get(page)?.push(box);
	}

	return { byFileLine, byPage, byMark, left, top };
};

export function parseSynctex(bytes: Uint8Array): SourceMapData {
	const index = buildIndex(decode(bytes));

	return {
		forward(file: string, line: number): SourceMapForwardResult | null {
			const target = normalize(file);
			const targetBase = target.split('/').pop() ?? '';

			const rankFile = (indexed: string): number => {
				const n = normalize(indexed);
				if (n === target) return 0;
				if (n.endsWith(`/${target}`) || target.endsWith(`/${n}`)) return 1;
				if (targetBase && n.split('/').pop() === targetBase) return 2;
				return Number.POSITIVE_INFINITY;
			};

			let bestRank = Number.POSITIVE_INFINITY;
			for (const key of index.byFileLine.keys()) {
				bestRank = Math.min(
					bestRank,
					rankFile(key.substring(0, key.lastIndexOf(':'))),
				);
			}
			if (bestRank === Number.POSITIVE_INFINITY) return null;

			let exact: Box[] = [];
			let nearest: Box[] = [];
			let nearestDelta = Number.POSITIVE_INFINITY;

			for (const [key, boxes] of index.byFileLine) {
				const colon = key.lastIndexOf(':');
				if (rankFile(key.substring(0, colon)) !== bestRank) continue;

				const blockLine = Number.parseInt(key.substring(colon + 1), 10);
				if (blockLine === line) {
					exact = exact.concat(boxes);
					continue;
				}

				const delta = Math.abs(blockLine - line);
				if (delta < nearestDelta) {
					nearestDelta = delta;
					nearest = boxes.slice();
				} else if (delta === nearestDelta) {
					nearest = nearest.concat(boxes);
				}
			}

			// The lines of text this source line really produced, when TeX recorded them.
			const marked = [...index.byMark]
				.filter(
					([key]) =>
						Number(key.substring(key.lastIndexOf(':') + 1)) === line &&
						rankFile(key.substring(0, key.lastIndexOf(':'))) === bestRank,
				)
				.flatMap(([, boxes]) => [...boxes]);
			const candidates = marked.some((b) => b.width > 0)
				? marked
				: exact.length > 0
					? exact
					: nearest;
			if (candidates.length === 0) return null;

			const page = candidates[0].page;
			const onPage = candidates.filter((b) => b.page === page && b.width > 0);
			if (onPage.length === 0) return null;

			const rects = onPage.map((b) => ({
				x: b.x + index.left,
				y: b.y - b.height + index.top,
				width: b.width,
				height: b.height + b.depth,
			}));

			// Nested TeX boxes would draw frames inside frames; show one around them all.
			const x = Math.min(...rects.map((r) => r.x));
			const y = Math.min(...rects.map((r) => r.y));
			return {
				page,
				rects: [
					{
						x,
						y,
						width: Math.max(...rects.map((r) => r.x + r.width)) - x,
						height: Math.max(...rects.map((r) => r.y + r.height)) - y,
					},
				],
			};
		},

		reverse(
			page: number,
			pageX: number,
			pageY: number,
		): SourceMapReverseResult | null {
			const x = pageX - index.left;
			const y = pageY - index.top;
			const boxes = index.byPage.get(page);
			if (!boxes?.length) return null;

			const lineHeights = boxes
				.filter((b) => !b.isVbox && b.height + b.depth > 0)
				.map((b) => b.height + b.depth)
				.sort((a, b) => a - b);
			const medianLineHeight = lineHeights.length
				? lineHeights[Math.floor(lineHeights.length / 2)]
				: 0;
			const maxBoxHeight =
				medianLineHeight > 0
					? medianLineHeight * CONTAINER_HEIGHT_LINE_MULTIPLE
					: Number.POSITIVE_INFINITY;

			const selectBox = (applyCap: boolean): Box | null => {
				let bestContained: Box | null = null;
				let bestScore = Number.POSITIVE_INFINITY;
				let closest: Box | null = null;
				let closestDist = Number.POSITIVE_INFINITY;

				for (const b of boxes) {
					const boxHeight = b.height + b.depth;
					if (applyCap && boxHeight > maxBoxHeight) continue;

					const top = b.y - b.height;
					const bottom = b.y + b.depth;
					const right = b.x + b.width;

					if (x >= b.x && x <= right && y >= top && y <= bottom) {
						const cx = b.x + b.width / 2;
						const cy = (top + bottom) / 2;
						const dx = x - cx;
						const dy = y - cy;
						const area = b.width * (boxHeight || 1) || 1;
						const score = (dx * dx + dy * dy) * Math.sqrt(area);
						if (bestContained === null || score < bestScore) {
							bestScore = score;
							bestContained = b;
						}
					} else if (applyCap) {
						const cx = Math.max(b.x, Math.min(x, right));
						const cy = Math.max(top, Math.min(y, bottom));
						const dx = x - cx;
						const dy = y - cy;
						const lineHeight = boxHeight || 1;
						if (Math.abs(dy) > lineHeight * FALLBACK_VERTICAL_LINE_TOLERANCE)
							continue;
						const dist = dx * dx + dy * dy;
						if (dist < closestDist) {
							closestDist = dist;
							closest = b;
						}
					}
				}

				return bestContained ?? closest;
			};

			const hit = selectBox(true) ?? selectBox(false);
			if (!hit) return null;

			// A mark sits where a word ends, so the word under the pointer belongs to
			// the next one. The space filling a paragraph's last line is not a word.
			const words = hit.marks.some((item) => item.word)
				? hit.marks.filter((item) => item.word)
				: hit.marks;
			const mark =
				words.find((item) => item.x >= x) ?? words[words.length - 1];
			if (mark) return { file: mark.file, line: mark.line };

			const line = hit.isVbox ? Math.max(1, hit.line - 1) : hit.line;

			return {
				file: hit.file,
				line,
				column: hit.column >= 0 ? hit.column : undefined,
			};
		},
	};
}
