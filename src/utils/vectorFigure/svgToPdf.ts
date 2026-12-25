// Turns the SVG that draw.io exports into a one-page vector PDF. It reads the
// drawing as the browser has laid it out, so wrapped and aligned labels land
// where they were on screen. Shapes stay shapes; letters become outlines.

import type { OutlineFont } from './cffFont';
import { pathOperators } from './pathData';
import { createPdf, n, type PdfImage } from './pdfWriter';

/** The drawing uses something this cannot keep, so the caller should not pretend it did. */
export class UnsupportedDrawing extends Error {}

export const FIGURE_FONT = 'AztexFigure';
const SHAPES = 'path,rect,circle,ellipse,line,polyline,polygon,image,text,foreignObject,use';

type Pdf = ReturnType<typeof createPdf>;

function color(value: string): { rgb: number[]; alpha: number } | undefined {
	const parts = value.match(/[\d.]+/g)?.map(Number);
	if (!parts || !/^rgb|^color\(srgb/.test(value)) return undefined;
	const [r, g, b, alpha = 1] = parts, unit = value.startsWith('rgb') ? 255 : 1;
	return alpha > 0 ? { rgb: [r / unit, g / unit, b / unit], alpha } : undefined;
}
const rgb = (values: number[]) => values.map(n).join(' ');

/** How see-through an element is, counting every group around it. */
function fade(element: Element, root: Element) {
	let value = 1;
	for (let at: Element | null = element; at && at !== root; at = at.parentElement) value *= Number(getComputedStyle(at).opacity || 1);
	return value;
}

function geometry(element: SVGElement): string {
	const get = (name: string) => (element as any)[name]?.baseVal?.value ?? Number(element.getAttribute(name) || 0);
	const tag = element.localName;
	if (tag === 'path') return pathOperators(element.getAttribute('d') || '');
	if (tag === 'line') return pathOperators(`M${get('x1')} ${get('y1')}L${get('x2')} ${get('y2')}`);
	if (tag === 'polyline' || tag === 'polygon') {
		const points = element.getAttribute('points')?.trim();
		return points ? pathOperators(`M${points}${tag === 'polygon' ? 'Z' : ''}`) : '';
	}
	if (tag === 'circle' || tag === 'ellipse') {
		const cx = get('cx'), cy = get('cy'), rx = tag === 'circle' ? get('r') : get('rx'), ry = tag === 'circle' ? get('r') : get('ry');
		return rx && ry ? pathOperators(`M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`) : '';
	}
	const x = get('x'), y = get('y'), w = get('width'), h = get('height');
	if (!w || !h) return '';
	const given = element.getAttribute('rx') ?? element.getAttribute('ry');
	const rx = Math.min(given === null ? 0 : get(element.hasAttribute('rx') ? 'rx' : 'ry'), w / 2);
	const ry = Math.min(given === null ? 0 : get(element.hasAttribute('ry') ? 'ry' : 'rx'), h / 2);
	return pathOperators(rx && ry
		? `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${h - 2 * ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${2 * rx - w}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${2 * ry - h}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z`
		: `M${x} ${y}h${w}v${h}h${-w}z`);
}

/** A gradient that also fades: PDF shadings carry no opacity, so it is laid down in thin bands. */
function bands(pdf: Pdf, [x1, y1, x2, y2]: number[], stops: { offset: number; color: number[]; alpha: number }[], alpha: number) {
	const dx = x2 - x1, dy = y2 - y1, count = 48;
	const at = (t: number, side: number) => `${n(x1 + t * dx - side * dy)} ${n(y1 + t * dy + side * dx)}`;
	for (let i = 0; i < count; i++) {
		const t = (i + 0.5) / count, after = stops.findIndex((stop) => stop.offset >= t);
		const b = stops[after < 0 ? stops.length - 1 : after], a = stops[after < 0 ? stops.length - 1 : Math.max(0, after - 1)];
		const mix = b.offset > a.offset ? Math.min(1, Math.max(0, (t - a.offset) / (b.offset - a.offset))) : 0;
		const opacity = alpha * (a.alpha + (b.alpha - a.alpha) * mix);
		pdf.opacity(opacity, opacity);
		const from = i ? i / count : -2, to = i === count - 1 ? 3 : (i + 1) / count;
		pdf.add(`${rgb(a.color.map((value, k) => value + (b.color[k] - value) * mix))} rg ${at(from, 3)} m ${at(to, 3)} l ${at(to, -3)} l ${at(from, -3)} l f`);
	}
}

function gradient(pdf: Pdf, root: SVGSVGElement, element: SVGGraphicsElement, operators: string, reference: string, rule: string, alpha: number) {
	const id = reference.match(/#([^"')]+)/)?.[1];
	const source = id ? root.querySelector(`#${CSS.escape(id)}`) : null;
	if (!source || !/Gradient$/i.test(source.localName) || source.getAttribute('gradientUnits') === 'userSpaceOnUse') throw new UnsupportedDrawing('pattern fill');
	const stops = [...source.querySelectorAll('stop')].map((stop) => {
		const style = getComputedStyle(stop), offset = stop.getAttribute('offset') || '0', paint = color(style.stopColor);
		return { offset: parseFloat(offset) / (offset.includes('%') ? 100 : 1), color: paint?.rgb ?? [1, 1, 1], alpha: (paint?.alpha ?? 0) * Number(style.stopOpacity || 1) };
	});
	if (!stops.length) return;
	const part = (name: string, fallback: string) => { const value = source.getAttribute(name) ?? fallback; return parseFloat(value) / (value.includes('%') ? 100 : 1); };
	const radial = source.localName === 'radialGradient', box = element.getBBox();
	const coords = radial
		? [part('fx', source.getAttribute('cx') ?? '50%'), part('fy', source.getAttribute('cy') ?? '50%'), 0, part('cx', '50%'), part('cy', '50%'), part('r', '50%')]
		: [part('x1', '0%'), part('y1', '0%'), part('x2', '100%'), part('y2', '0%')];
	pdf.add(`q ${operators} ${rule === 'evenodd' ? 'W*' : 'W'} n ${n(box.width)} 0 0 ${n(box.height)} ${n(box.x)} ${n(box.y)} cm`);
	if (stops.every((stop) => stop.alpha === 1)) pdf.shade(coords, stops, radial);
	else if (radial) throw new UnsupportedDrawing('see-through round gradient');
	else bands(pdf, coords, stops, alpha);
	pdf.add('Q');
}

function shape(pdf: Pdf, root: SVGSVGElement, element: SVGGraphicsElement, style: CSSStyleDeclaration) {
	const operators = geometry(element);
	if (!operators) return;
	const group = fade(element, root), rule = style.fillRule;
	const gradientFill = style.fill.startsWith('url(');
	const fill = color(style.fill), stroke = parseFloat(style.strokeWidth) > 0 ? color(style.stroke) : undefined;
	if (gradientFill) {
		pdf.add('q');
		pdf.opacity(group * Number(style.fillOpacity), group);
		gradient(pdf, root, element, operators, style.fill, rule, group * Number(style.fillOpacity));
		pdf.add('Q');
	}
	if (!fill && !stroke) return;
	pdf.add('q');
	pdf.opacity(group * (fill?.alpha ?? 1) * Number(style.fillOpacity), group * (stroke?.alpha ?? 1) * Number(style.strokeOpacity));
	if (fill) pdf.add(`${rgb(fill.rgb)} rg`);
	if (stroke) {
		const dashes = style.strokeDasharray === 'none' ? [] : (style.strokeDasharray.match(/[\d.]+/g) ?? []).map(Number);
		const cap = ({ butt: 0, round: 1, square: 2 } as Record<string, number>)[style.strokeLinecap] ?? 0;
		const join = ({ miter: 0, round: 1, bevel: 2 } as Record<string, number>)[style.strokeLinejoin] ?? 0;
		pdf.add(`${rgb(stroke.rgb)} RG ${n(parseFloat(style.strokeWidth))} w ${cap} J ${join} j ${n(Number(style.strokeMiterlimit) || 4)} M [${dashes.map(n).join(' ')}] ${n(parseFloat(style.strokeDashoffset) || 0)} d`);
	}
	const even = rule === 'evenodd' ? '*' : '';
	pdf.add(`${operators} ${fill && stroke ? `B${even}` : fill ? `f${even}` : 'S'} Q`);
}

/**
 * draw.io casts shadows with a CSS filter, which PDF has no counterpart for:
 * the group's shapes are drawn once more in the shadow colour, a step aside.
 */
function shadow(pdf: Pdf, root: SVGSVGElement, group: Element, origin: DOMMatrix) {
	const filter = getComputedStyle(group).filter;
	const cast = filter.match(/^drop-shadow\((rgba?\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px(?: [\d.]+px)?\)$/);
	const ink = cast && color(cast[1]);
	if (!cast || !ink) throw new UnsupportedDrawing('filter');
	for (const element of group.querySelectorAll<SVGGraphicsElement>('path,rect,circle,ellipse,line,polyline,polygon')) {
		const matrix = element.getScreenCTM(), style = getComputedStyle(element);
		if (!matrix || style.display === 'none' || style.visibility === 'hidden' || element.closest('defs,clipPath,marker,pattern,mask')) continue;
		const fill = style.fill !== 'none', stroke = style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0, operators = geometry(element);
		if (!operators || (!fill && !stroke)) continue;
		const m = new DOMMatrix().translate(Number(cast[2]), Number(cast[3])).multiply(origin.multiply(matrix));
		const alpha = ink.alpha * fade(element, root);
		pdf.add(`q ${[m.a, m.b, m.c, m.d, m.e, m.f].map(n).join(' ')} cm`);
		pdf.opacity(alpha, alpha);
		pdf.add(`${rgb(ink.rgb)} rg ${rgb(ink.rgb)} RG ${n(parseFloat(style.strokeWidth) || 1)} w ${operators} ${fill && stroke ? 'B' : fill ? 'f' : 'S'} Q`);
	}
}

/** The nearest element around this one that a filter applies to. */
function filtered(element: Element, root: Element) {
	for (let at: Element | null = element; at && at !== root; at = at.parentElement) {
		const value = getComputedStyle(at).filter;
		if (value && value !== 'none') return at;
	}
	return null;
}

async function pixels(source: string, width: number, height: number): Promise<PdfImage> {
	const image = new Image();
	image.src = source;
	await image.decode().catch(() => { throw new UnsupportedDrawing('picture that could not be read'); });
	// Keep a photograph's own pixels; give a vector clip art enough of them to stay sharp.
	const vector = /^data:image\/svg|\.svg($|\?)/i.test(source);
	const scale = Math.min(4096 / Math.max(width, height, 1), vector ? 6 : Math.max(1, image.naturalWidth / width, image.naturalHeight / height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext('2d')!;
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	const size = canvas.width * canvas.height, colors = new Uint8Array(size * 3), alpha = new Uint8Array(size);
	let solid = true;
	for (let i = 0; i < size; i++) {
		colors.set(data.subarray(i * 4, i * 4 + 3), i * 3);
		alpha[i] = data[i * 4 + 3];
		if (alpha[i] !== 255) solid = false;
	}
	return { width: canvas.width, height: canvas.height, rgb: colors, alpha: solid ? undefined : alpha };
}

async function picture(pdf: Pdf, root: SVGSVGElement, element: SVGImageElement) {
	const source = element.href.baseVal, box = element.getBBox();
	if (!source || !box.width || !box.height) return;
	if (!/^data:/.test(source) && new URL(source, location.href).origin !== location.origin) throw new UnsupportedDrawing('picture from another website');
	const image = await pixels(source, box.width, box.height);
	let { x, y, width, height } = box;
	if (element.getAttribute('preserveAspectRatio') !== 'none') {
		const scale = Math.min(width / image.width, height / image.height), w = image.width * scale, h = image.height * scale;
		x += (width - w) / 2; y += (height - h) / 2; width = w; height = h;
	}
	pdf.add('q');
	pdf.opacity(fade(element, root), 1);
	pdf.image(image, x, y, width, height);
	pdf.add('Q');
}

/** Draws the text below `holder`; `local` maps a point on the screen into the coordinates in force. */
function letters(pdf: Pdf, font: OutlineFont, holder: Element, root: Element, local: (x: number, y: number) => [number, number], unit: number) {
	const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT), range = document.createRange(), missing = new Set<string>();
	for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
		const parent = node.parentElement!, style = getComputedStyle(parent);
		if (style.visibility === 'hidden' || style.display === 'none' || /^(style|script)$/i.test(parent.localName)) continue;
		const paint = color(parent instanceof SVGElement ? style.fill : style.color);
		const size = parseFloat(style.fontSize);
		if (!paint || !size) continue;
		const bold = Number(style.fontWeight) >= 600, slant = style.fontStyle === 'normal' ? 0 : 0.2, alpha = fade(parent, root) * paint.alpha;
		let offset = 0;
		for (const character of node.data) {
			const start = offset;
			offset += character.length;
			if (/\s/.test(character)) continue;
			range.setStart(node, start);
			range.setEnd(node, offset);
			const box = range.getClientRects()[0];
			if (!box || !box.height) continue;
			const glyph = font.glyph(character.codePointAt(0)!);
			if (!glyph) { missing.add(character); continue; }
			const [x, top] = local(box.left, box.top), height = box.height * unit;
			const baseline = top + height * font.ascent / (font.ascent + font.descent);
			const scale = size / font.unitsPerEm;
			pdf.add('q');
			pdf.opacity(alpha, alpha);
			pdf.add(`${rgb(paint.rgb)} rg ${n(scale)} 0 ${n(scale * slant)} ${n(-scale)} ${n(x)} ${n(baseline)} cm`);
			// Aztex ships one weight: bold is the same outline drawn a little fatter.
			pdf.add(bold ? `${rgb(paint.rgb)} RG ${n(font.unitsPerEm * 0.03)} w 1 j ${glyph.path} B Q` : `${glyph.path} f Q`);
		}
	}
	if (missing.size) throw new UnsupportedDrawing([...missing].join(' '));
}

/** Backgrounds, borders and underlines that HTML labels draw with CSS. */
function boxes(pdf: Pdf, holder: Element, local: (x: number, y: number) => [number, number], unit: number) {
	for (const element of holder.querySelectorAll('*')) {
		if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
		const style = getComputedStyle(element);
		if (style.visibility === 'hidden' || style.display === 'none') continue;
		const background = color(style.backgroundColor);
		let border = style.borderTopStyle === 'none' ? undefined : color(style.borderTopColor);
		// Browsers shade the old bevelled borders of tables into a light grey.
		if (border && /inset|outset/.test(style.borderTopStyle)) border = { rgb: [0.55, 0.55, 0.55], alpha: 1 };
		const underline = style.textDecorationLine.includes('underline'), struck = style.textDecorationLine.includes('line-through');
		if (!background && !border && !underline && !struck) continue;
		for (const rect of element.getClientRects()) {
			const [x, y] = local(rect.left, rect.top), w = rect.width * unit, h = rect.height * unit;
			if (!w || (!h && element.localName !== 'hr')) continue;
			if (background) pdf.add(`q ${rgb(background.rgb)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f Q`);
			if (border) {
				const line = (parseFloat(style.borderTopWidth) || 1) * (/inset|outset/.test(style.borderTopStyle) ? 0.75 : 1);
				pdf.add(element.localName === 'hr'
					? `q ${rgb(border.rgb)} rg ${n(x)} ${n(y)} ${n(w)} ${n(line)} re f Q`
					: `q ${rgb(border.rgb)} RG ${n(line)} w ${n(x + line / 2)} ${n(y + line / 2)} ${n(w - line)} ${n(h - line)} re S Q`);
			}
			const ink = color(style.color);
			if (!ink) continue;
			const thickness = parseFloat(style.fontSize) / 16;
			if (underline) pdf.add(`q ${rgb(ink.rgb)} rg ${n(x)} ${n(y + h * 0.88)} ${n(w)} ${n(thickness)} re f Q`);
			if (struck) pdf.add(`q ${rgb(ink.rgb)} rg ${n(x)} ${n(y + h * 0.55)} ${n(w)} ${n(thickness)} re f Q`);
		}
	}
}

/**
 * `source` is the SVG markup. The font must already be registered in the page as
 * FIGURE_FONT, so that lines break where the outlines will need them to.
 */
export async function svgToPdf(source: string, font: OutlineFont): Promise<Uint8Array> {
	const parsed = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
	if (parsed.localName !== 'svg') throw new Error('The drawing is not an SVG image.');
	parsed.querySelectorAll('script').forEach((node) => node.remove());
	// Draw it off screen at its own size, in the light colours a printed page needs.
	// The shadow root keeps Aztex's own style sheets away from the labels' tables and rules.
	const holder = document.createElement('div');
	holder.style.cssText = 'all:initial;display:block;position:fixed;left:-100000px;top:0;color-scheme:light';
	const style = document.createElement('style');
	style.textContent = `*{font-family:${FIGURE_FONT}!important;font-synthesis:none;font-kerning:none;font-variant-ligatures:none}`;
	const root = document.importNode(parsed, true) as unknown as SVGSVGElement;
	const view = root.viewBox.baseVal;
	const width = view?.width || root.width.baseVal.value, height = view?.height || root.height.baseVal.value;
	if (!width || !height) throw new Error('The drawing is empty.');
	root.setAttribute('width', String(width));
	root.setAttribute('height', String(height));
	root.style.cssText += ';background:none;min-width:0;min-height:0;max-width:none';
	holder.attachShadow({ mode: 'open' }).append(style, root);
	document.body.append(holder);
	try {
		await document.fonts.ready;
		const pdf = createPdf(width, height);
		const origin = root.getScreenCTM()!.inverse(), shadowed = new Set<Element>();
		for (const element of root.querySelectorAll<SVGGraphicsElement>(SHAPES)) {
			if (element.closest('defs,clipPath,marker,pattern,mask') || (element.parentElement?.closest('foreignObject'))) continue;
			// Only the branch of a <switch> the browser chose has any layout.
			const matrix = element.getScreenCTM();
			const style = getComputedStyle(element);
			if (!matrix || style.display === 'none' || (element.localName !== 'foreignObject' && style.visibility === 'hidden')) continue;
			if (element.closest('switch') && element.localName !== 'foreignObject' && element.closest('switch')!.querySelector(':scope > foreignObject, :scope > g > foreignObject')) continue;
			if ((style.mask && style.mask !== 'none')) throw new UnsupportedDrawing('mask');
			const group = filtered(element, root);
			if (group && !shadowed.has(group)) {
				shadowed.add(group);
				shadow(pdf, root, group, origin);
			}
			const m = origin.multiply(matrix);
			// Nothing may vanish quietly: what is not drawn below is refused.
			if (element.localName === 'use') throw new UnsupportedDrawing('reused symbol');
			if (element.localName === 'foreignObject' && element.querySelector('svg,img,canvas,math,mjx-container')) throw new UnsupportedDrawing('formula or picture inside a label');
			pdf.add(`q ${[m.a, m.b, m.c, m.d, m.e, m.f].map(n).join(' ')} cm`);
			if (element.localName === 'image') await picture(pdf, root, element as SVGImageElement);
			else if (element.localName === 'foreignObject' || element.localName === 'text') {
				const back = matrix.inverse(), rotated = Math.abs(matrix.b) > 1e-6 || Math.abs(matrix.c) > 1e-6;
				// Character boxes are upright on screen, so a turned label is measured
				// with its turn taken away and turned again by the matrix above.
				const undone: [Element, string][] = [];
				if (rotated) for (let at: Element | null = element; at && at !== root; at = at.parentElement) {
					const transform = at.getAttribute('transform');
					if (transform) { undone.push([at, transform]); at.removeAttribute('transform'); }
				}
				const now = rotated ? element.getScreenCTM()!.inverse() : back;
				const local = (x: number, y: number): [number, number] => { const p = new DOMPoint(x, y).matrixTransform(now); return [p.x, p.y]; };
				const unit = Math.hypot(now.a, now.b);
				boxes(pdf, element, local, unit);
				letters(pdf, font, element, root, local, unit);
				for (const [at, transform] of undone) at.setAttribute('transform', transform);
			} else shape(pdf, root, element, style);
			pdf.add('Q');
		}
		return await pdf.finish();
	} finally {
		holder.remove();
	}
}
