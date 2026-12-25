// SVG path data as PDF path operators.

const COUNT: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const n = (value: number) => (Math.round(value * 1000) / 1000).toString();

/** An elliptical arc as up to four cubic curves (SVG 1.1, appendix F.6). */
function arc(x1: number, y1: number, rx: number, ry: number, angle: number, large: number, sweep: number, x2: number, y2: number) {
	if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
	if (x1 === x2 && y1 === y2) return [];
	const phi = angle * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
	const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, px = cos * dx + sin * dy, py = -sin * dx + cos * dy;
	rx = Math.abs(rx); ry = Math.abs(ry);
	const grow = px * px / (rx * rx) + py * py / (ry * ry);
	if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
	const under = rx * rx * py * py + ry * ry * px * px;
	const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under));
	const cx0 = factor * rx * py / ry, cy0 = -factor * ry * px / rx;
	const cx = cos * cx0 - sin * cy0 + (x1 + x2) / 2, cy = sin * cx0 + cos * cy0 + (y1 + y2) / 2;
	const start = Math.atan2((py - cy0) / ry, (px - cx0) / rx);
	let turn = Math.atan2((-py - cy0) / ry, (-px - cx0) / rx) - start;
	if (!sweep && turn > 0) turn -= 2 * Math.PI;
	if (sweep && turn < 0) turn += 2 * Math.PI;
	const pieces = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9)), step = turn / pieces, k = 4 / 3 * Math.tan(step / 4);
	const at = (a: number) => [cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos];
	const slope = (a: number) => [-rx * Math.sin(a) * cos - ry * Math.cos(a) * sin, -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos];
	return Array.from({ length: pieces }, (_, i) => {
		const a = start + i * step, b = a + step, p = at(a), q = i === pieces - 1 ? [x2, y2] : at(b), d = slope(a), e = slope(b);
		return [p[0] + k * d[0], p[1] + k * d[1], q[0] - k * e[0], q[1] - k * e[1], q[0], q[1]];
	});
}

export function pathOperators(d: string): string {
	const tokens = d.match(/[a-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? [];
	const out: string[] = [];
	let at = 0, command = '', x = 0, y = 0, startX = 0, startY = 0, lastC: number[] | null = null, lastQ: number[] | null = null;
	const read = () => {
		// The two flags of an arc may be written without anything between them.
		if (command.toLowerCase() === 'a') {
			const values: number[] = [];
			while (values.length < 7) {
				let token = tokens[at];
				if ((values.length === 3 || values.length === 4) && token.length > 1 && /^[01]/.test(token)) { tokens[at] = token.slice(1); token = token[0]; }
				else at++;
				values.push(Number(token));
			}
			return values;
		}
		return tokens.slice(at, at += COUNT[command.toLowerCase()]).map(Number);
	};
	const cubic = (a: number, b: number, c: number, e: number, f: number, g: number) => { out.push(`${[a, b, c, e, f, g].map(n).join(' ')} c`); x = f; y = g; };
	while (at < tokens.length) {
		if (/[a-z]/i.test(tokens[at])) command = tokens[at++];
		const kind = command.toLowerCase(), relative = command === kind, ox = relative ? x : 0, oy = relative ? y : 0;
		if (kind === 'z') { out.push('h'); x = startX; y = startY; lastC = lastQ = null; command = ''; continue; }
		if (!(kind in COUNT)) break;
		const v = read();
		let nextC: number[] | null = null, nextQ: number[] | null = null;
		if (kind === 'm') { x = startX = ox + v[0]; y = startY = oy + v[1]; out.push(`${n(x)} ${n(y)} m`); command = relative ? 'l' : 'L'; }
		else if (kind === 'l' || kind === 'h' || kind === 'v') {
			const px = kind === 'v' ? x : ox + v[0], py = kind === 'h' ? y : oy + v[kind === 'v' ? 0 : 1];
			x = px; y = py; out.push(`${n(x)} ${n(y)} l`);
		} else if (kind === 'c') { nextC = [ox + v[2], oy + v[3]]; cubic(ox + v[0], oy + v[1], nextC[0], nextC[1], ox + v[4], oy + v[5]); }
		else if (kind === 's') {
			const first: number[] = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
			nextC = [ox + v[0], oy + v[1]]; cubic(first[0], first[1], nextC[0], nextC[1], ox + v[2], oy + v[3]);
		} else if (kind === 'q' || kind === 't') {
			const control: number[] = kind === 'q' ? [ox + v[0], oy + v[1]] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
			const px = ox + v[kind === 'q' ? 2 : 0], py = oy + v[kind === 'q' ? 3 : 1];
			nextQ = control;
			cubic(x + 2 / 3 * (control[0] - x), y + 2 / 3 * (control[1] - y), px + 2 / 3 * (control[0] - px), py + 2 / 3 * (control[1] - py), px, py);
		} else if (kind === 'a') {
			const px = ox + v[5], py = oy + v[6];
			for (const piece of arc(x, y, v[0], v[1], v[2], v[3], v[4], px, py)) cubic(...(piece as [number, number, number, number, number, number]));
			x = px; y = py;
		}
		lastC = nextC; lastQ = nextQ;
	}
	return out.join(' ');
}
