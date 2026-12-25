/** @jest-environment node */
import fs from 'fs';
import { readFont } from '../../src/utils/vectorFigure/cffFont';
import { pathOperators } from '../../src/utils/vectorFigure/pathData';
import { createPdf } from '../../src/utils/vectorFigure/pdfWriter';

const file = fs.readFileSync('templates/superconductor/fonts/NotoSansTC-Regular.otf');
const font = readFont(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

test('every letter of the shipped font can be outlined', () => {
	let drawn = 0;
	for (let code = 33; code <= 0xffef; code++) {
		const glyph = font.glyph(code);
		if (!glyph) continue;
		drawn++;
		expect(glyph.path).not.toMatch(/NaN|undefined/);
	}
	expect(drawn).toBeGreaterThan(7000);
	for (const letter of 'Aa1中測αΩ±×≤，。') {
		const glyph = font.glyph(letter.codePointAt(0)!)!;
		expect(glyph.path).toMatch(/ m .*h$/);
		// Inside the em square, give or take an overshoot: a mis-read charstring runs far away.
		for (const value of glyph.path.match(/-?[\d.]+/g)!.map(Number)) expect(Math.abs(value)).toBeLessThan(font.unitsPerEm * 1.3);
	}
	expect(font.glyph(0x1f600)).toBeUndefined();
});

test('path data keeps its shape', () => {
	expect(pathOperators('M 1 2 l 3 0 v 4 H 1 z')).toBe('1 2 m 4 2 l 4 6 l 1 6 l h');
	expect(pathOperators('M0 0 10 0 10 10')).toBe('0 0 m 10 0 l 10 10 l');
	expect(pathOperators('M0 0 Q 3 0 3 3')).toBe('0 0 m 2 0 3 1 3 3 c');
	// A quarter circle, with the arc flags written without spaces.
	expect(pathOperators('M10 0A10 10 0 0110 0')).toBe('10 0 m');
	expect(pathOperators('M10 0a10 10 0 01-10 10')).toBe('10 0 m 10 5.523 5.523 10 0 10 c');
});

test('the PDF points at its own objects', async () => {
	const pdf = createPdf(100, 40);
	pdf.opacity(0.5, 1);
	pdf.add('0 0 10 10 re f');
	pdf.image({ width: 1, height: 1, rgb: new Uint8Array([255, 0, 0]), alpha: new Uint8Array([128]) }, 0, 0, 10, 10);
	const text = Buffer.from(await pdf.finish()).toString('latin1');
	expect(text).toContain('/MediaBox [0 0 75 30]');
	const table = Number(text.match(/startxref\n(\d+)/)![1]);
	expect(text.slice(table, table + 4)).toBe('xref');
	const offsets = [...text.slice(table).matchAll(/(\d{10}) 00000 n/g)].map((match) => Number(match[1]));
	offsets.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
	expect(offsets.length).toBe(6);
});
