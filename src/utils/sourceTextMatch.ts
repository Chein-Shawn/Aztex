// The position map knows where each box of text began, which can be a line or
// two away from the words that were clicked. The words themselves settle it.

export interface ClickedText {
	/** Text drawn around the pointer. */
	text: string;
	/** Which character of it the pointer was on. */
	offset: number;
}

const NEARBY = 25;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const LETTER = /[\p{L}\p{N}]/u;

// Letters and digits only, each remembering where it stood.
function letters(text: string): { value: string; at: number[] } {
	let value = '';
	const at: number[] = [];
	let index = 0;
	for (const char of text) {
		for (const part of char.normalize('NFKC')) {
			if (LETTER.test(part)) {
				value += part;
				for (let unit = 0; unit < part.length; unit++) at.push(index);
			}
		}
		index += char.length;
	}
	return { value, at };
}

/** The line and column of the clicked words, searched near `line`. */
export function findClickedText(
	source: string,
	line: number,
	clicked: ClickedText,
): { line: number; column: number } | null {
	const seen = letters(clicked.text);
	if (!seen.value) return null;
	const after = seen.at.findIndex((at) => at >= clicked.offset);
	const centre = after < 0 ? seen.value.length - 1 : after;

	const rows = source.split('\n');
	const nearby: { line: number; value: string; at: number[] }[] = [];
	const last = Math.min(rows.length, line + NEARBY);
	for (let n = Math.max(1, line - NEARBY); n <= last; n++) {
		const row = rows[n - 1].replace(/(^|[^\\])%.*$/, '$1');
		const plain = letters(row);
		if (plain.value) nearby.push({ line: n, ...plain });
	}

	for (let size = Math.min(24, seen.value.length); size >= 4; size--) {
		const from = Math.max(0, centre - size + 1);
		const to = Math.min(centre, seen.value.length - size);
		let best: { line: number; column: number } | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (let start = from; start <= to; start++) {
			const piece = seen.value.substring(start, start + size);
			// Four Chinese characters say as much as eight Latin letters.
			if (size < 8 && !CJK.test(piece)) continue;
			for (const row of nearby) {
				const found = row.value.indexOf(piece);
				if (found < 0) continue;
				const distance = Math.abs(row.line - line);
				if (distance >= bestDistance) continue;
				bestDistance = distance;
				best = { line: row.line, column: row.at[found + centre - start] };
			}
		}
		if (best) return best;
	}
	return null;
}

/** The text drawn under the pointer on a page that has a text layer. */
export function clickedText(event: MouseEvent): ClickedText | undefined {
	const target = event.target as HTMLElement | null;
	const piece = target?.closest?.('.textLayer span');
	const layer = piece?.closest('.textLayer');
	if (!piece || !layer || !piece.textContent) return undefined;

	const frame = piece.getBoundingClientRect();
	const share =
		frame.width > 0 ? (event.clientX - frame.left) / frame.width : 0;
	const own = piece.textContent;
	const inside = Math.min(
		own.length - 1,
		Math.max(0, Math.floor(share * own.length)),
	);

	// Chinese and mathematics are often drawn a few characters at a time.
	const pieces = [...layer.querySelectorAll('span')].filter(
		(item) => !item.querySelector('span') && item.textContent,
	);
	const index = pieces.indexOf(piece as HTMLSpanElement);
	const join = (from: number, to: number) =>
		pieces
			.slice(Math.max(0, from), to)
			.map((item) => item.textContent)
			.join('');
	const before = join(index - 6, index);
	return {
		text: before + own + join(index + 1, index + 7),
		offset: before.length + inside,
	};
}
