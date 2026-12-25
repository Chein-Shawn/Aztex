// Reads glyph outlines from an OpenType font with CFF outlines, such as the Noto
// Sans TC that Aztex ships. A figure then carries its letters as shapes: no font
// has to be embedded, and LaTeX shows exactly what was drawn.
// Formats: Adobe Technical Notes 5176 (CFF) and 5177 (Type 2 charstrings).

export interface Glyph { path: string; advance: number }
export interface OutlineFont {
	unitsPerEm: number;
	ascent: number;
	descent: number;
	/** PDF path operators in font units, y upwards. Undefined when the font lacks the character. */
	glyph(codePoint: number): Glyph | undefined;
}

type Dict = Record<number, number[]>;

export function readFont(data: ArrayBuffer): OutlineFont {
	const view = new DataView(data), bytes = new Uint8Array(data);
	const u16 = (at: number) => view.getUint16(at), u32 = (at: number) => view.getUint32(at);
	const tables: Record<string, number> = {};
	for (let i = 0; i < u16(4); i++) tables[String.fromCharCode(...bytes.subarray(12 + i * 16, 16 + i * 16))] = u32(20 + i * 16);
	if (tables['CFF '] === undefined) throw new Error('The font has no CFF outlines.');

	const number = (at: number, size: number) => { let value = 0; for (let i = 0; i < size; i++) value = value * 256 + bytes[at + i]; return value; };
	const index = (at: number) => {
		const count = u16(at), items: [number, number][] = [];
		if (!count) return { items, end: at + 2 };
		const size = bytes[at + 2], base = at + 2 + (count + 1) * size;
		for (let i = 0; i < count; i++) items.push([base + number(at + 3 + i * size, size), base + number(at + 3 + (i + 1) * size, size)]);
		return { items, end: items[count - 1][1] };
	};
	const dict = ([from, to]: [number, number]) => {
		const result: Dict = {};
		let stack: number[] = [];
		for (let at = from; at < to;) {
			const b = bytes[at];
			if (b <= 21) { result[b === 12 ? 1200 + bytes[at + 1] : b] = stack; stack = []; at += b === 12 ? 2 : 1; }
			else if (b === 28) { stack.push(view.getInt16(at + 1)); at += 3; }
			else if (b === 29) { stack.push(view.getInt32(at + 1)); at += 5; }
			else if (b === 30) { at++; while ((bytes[at] & 0x0f) !== 0x0f && (bytes[at] >> 4) !== 0x0f) at++; at++; stack.push(0); }
			else if (b < 247) { stack.push(b - 139); at += 1; }
			else if (b < 251) { stack.push((b - 247) * 256 + bytes[at + 1] + 108); at += 2; }
			else { stack.push(-(b - 251) * 256 - bytes[at + 1] - 108); at += 2; }
		}
		return result;
	};

	const cff = tables['CFF '];
	const names = index(cff + bytes[cff + 2]), tops = index(names.end), strings = index(tops.end), globals = index(strings.end).items;
	const top = dict(tops.items[0]);
	const chars = index(cff + top[17][0]).items;
	const locals = (entry: Dict) => {
		if (!entry[18]) return [] as [number, number][];
		const [size, offset] = entry[18], own = dict([cff + offset, cff + offset + size]);
		return own[19] ? index(cff + offset + own[19][0]).items : [];
	};
	// A font this large is split into several groups, each with its own subroutines.
	const groups = top[1236] ? index(cff + top[1236][0]).items.map((item) => locals(dict(item))) : [locals(top)];
	const groupOf = (glyph: number) => {
		if (!top[1237]) return 0;
		const at = cff + top[1237][0];
		if (bytes[at] === 0) return bytes[at + 1 + glyph];
		for (let i = 0; i < u16(at + 1); i++) if (glyph >= u16(at + 3 + i * 3) && glyph < u16(at + 6 + i * 3)) return bytes[at + 5 + i * 3];
		return 0;
	};

	const outline = (glyph: number) => {
		const subrs = groups[groupOf(glyph)] ?? [], out: string[] = [], stack: number[] = [];
		let x = 0, y = 0, stems = 0, width = false, open = false, done = false;
		const bias = (list: unknown[]) => list.length < 1240 ? 107 : list.length < 33900 ? 1131 : 32768;
		const point = (px: number, py: number) => `${Math.round(px * 100) / 100} ${Math.round(py * 100) / 100}`;
		const move = (dx: number, dy: number) => { if (open) out.push('h'); x += dx; y += dy; out.push(`${point(x, y)} m`); open = true; };
		const line = (dx: number, dy: number) => { x += dx; y += dy; out.push(`${point(x, y)} l`); };
		const curve = (a: number, b: number, c: number, d: number, e: number, f: number) => {
			const x1 = x + a, y1 = y + b, x2 = x1 + c, y2 = y1 + d;
			x = x2 + e; y = y2 + f;
			out.push(`${point(x1, y1)} ${point(x2, y2)} ${point(x, y)} c`);
		};
		// The first stack-clearing operator may carry the glyph's width in front.
		const skipWidth = (odd: boolean) => { if (!width && odd) stack.shift(); width = true; };
		const run = ([from, to]: [number, number]) => {
			for (let at = from; at < to && !done;) {
				const b = bytes[at++];
				if (b >= 32 || b === 28) {
					if (b === 28) { stack.push(view.getInt16(at)); at += 2; }
					else if (b < 247) stack.push(b - 139);
					else if (b < 251) stack.push((b - 247) * 256 + bytes[at++] + 108);
					else if (b < 255) stack.push(-(b - 251) * 256 - bytes[at++] - 108);
					else { stack.push(view.getInt32(at) / 65536); at += 4; }
					continue;
				}
				if (b === 10 || b === 29) { const list = b === 10 ? subrs : globals; run(list[stack.pop()! + bias(list)]); continue; }
				if (b === 11) return;
				const s = stack;
				if (b === 1 || b === 3 || b === 18 || b === 23) { skipWidth(s.length % 2 === 1); stems += s.length >> 1; }
				else if (b === 19 || b === 20) { skipWidth(s.length % 2 === 1); stems += s.length >> 1; at += (stems + 7) >> 3; }
				else if (b === 21) { skipWidth(s.length > 2); move(s[0], s[1]); }
				else if (b === 22) { skipWidth(s.length > 1); move(s[0], 0); }
				else if (b === 4) { skipWidth(s.length > 1); move(0, s[0]); }
				else if (b === 5) for (let i = 0; i + 1 < s.length; i += 2) line(s[i], s[i + 1]);
				else if (b === 6 || b === 7) for (let i = 0; i < s.length; i++) (i % 2 === 0) === (b === 6) ? line(s[i], 0) : line(0, s[i]);
				else if (b === 8) for (let i = 0; i + 5 < s.length; i += 6) curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]);
				else if (b === 24) { let i = 0; for (; i + 7 < s.length; i += 6) curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); line(s[i], s[i + 1]); }
				else if (b === 25) { let i = 0; for (; i + 7 < s.length; i += 2) line(s[i], s[i + 1]); curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); }
				else if (b === 26 || b === 27) {
					let i = 0, first = s.length % 4 === 1 ? s[i++] : 0;
					for (; i + 3 < s.length; i += 4, first = 0) b === 26 ? curve(first, s[i], s[i + 1], s[i + 2], 0, s[i + 3]) : curve(s[i], first, s[i + 1], s[i + 2], s[i + 3], 0);
				} else if (b === 30 || b === 31) {
					for (let i = 0, across = b === 31; i + 3 < s.length; i += 4, across = !across) {
						const last = s.length - i === 5 ? s[i + 4] : 0;
						across ? curve(s[i], 0, s[i + 1], s[i + 2], last, s[i + 3]) : curve(0, s[i], s[i + 1], s[i + 2], s[i + 3], last);
					}
				} else if (b === 12) {
					const flex = bytes[at++];
					if (flex === 35) { curve(s[0], s[1], s[2], s[3], s[4], s[5]); curve(s[6], s[7], s[8], s[9], s[10], s[11]); }
					else if (flex === 34) { curve(s[0], 0, s[1], s[2], s[3], 0); curve(s[4], 0, s[5], -s[2], s[6], 0); }
					else if (flex === 36) { curve(s[0], s[1], s[2], s[3], s[4], 0); curve(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); }
					else if (flex === 37) {
						const dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9], wide = Math.abs(dx) > Math.abs(dy);
						curve(s[0], s[1], s[2], s[3], s[4], s[5]); curve(s[6], s[7], s[8], s[9], wide ? s[10] : -dx, wide ? -dy : s[10]);
					} else throw new Error('Unsupported glyph instruction.');
				} else if (b === 14) { skipWidth(s.length % 2 === 1); if (open) out.push('h'); done = true; }
				else throw new Error('Unsupported glyph instruction.');
				stack.length = 0;
			}
		};
		run(chars[glyph]);
		return out.join(' ');
	};

	const cmap = () => {
		const at = tables.cmap;
		let best = 0, format = 0;
		for (let i = 0; i < u16(at + 2); i++) {
			const table = at + u32(at + 8 + i * 8), kind = u16(table);
			if ((kind === 4 || kind === 12) && kind > format) { best = table; format = kind; }
		}
		return (code: number) => {
			if (format === 12) {
				for (let i = 0; i < u32(best + 12); i++) {
					const group = best + 16 + i * 12;
					if (code >= u32(group) && code <= u32(group + 4)) return u32(group + 8) + code - u32(group);
				}
				return 0;
			}
			const count = u16(best + 6) / 2, ends = best + 14, starts = ends + count * 2 + 2, deltas = starts + count * 2, ranges = deltas + count * 2;
			for (let i = 0; i < count; i++) if (code <= u16(ends + i * 2)) {
				const start = u16(starts + i * 2), range = u16(ranges + i * 2);
				if (code < start) return 0;
				if (!range) return (code + u16(deltas + i * 2)) & 0xffff;
				const glyph = u16(ranges + i * 2 + range + (code - start) * 2);
				return glyph ? (glyph + u16(deltas + i * 2)) & 0xffff : 0;
			}
			return 0;
		};
	};

	const lookup = cmap(), metrics = u16(tables.hhea + 34), cache = new Map<number, Glyph | undefined>();
	return {
		unitsPerEm: u16(tables.head + 18),
		ascent: view.getInt16(tables.hhea + 4),
		descent: -view.getInt16(tables.hhea + 6),
		glyph(code) {
			if (!cache.has(code)) {
				const id = lookup(code);
				cache.set(code, id ? { path: outline(id), advance: u16(tables.hmtx + Math.min(id, metrics - 1) * 4) } : undefined);
			}
			return cache.get(code);
		},
	};
}
