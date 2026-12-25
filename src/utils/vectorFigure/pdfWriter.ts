// The little of PDF a one-page figure needs. Coordinates given to the page are
// CSS pixels from the top left; one pixel becomes 0.75 pt, its size on screen.

export interface PdfImage { width: number; height: number; rgb: Uint8Array; alpha?: Uint8Array }
type Stop = { offset: number; color: number[] };

export const n = (value: number) => (Math.round(value * 1000) / 1000).toString();

async function deflate(data: Uint8Array) {
	const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function createPdf(width: number, height: number) {
	const content: string[] = [], alphas = new Map<string, number>(), shadings: string[] = [], images: PdfImage[] = [];
	return {
		add(operators: string) { content.push(operators); },
		/** Selects how see-through the next fill and stroke are. */
		opacity(fill: number, stroke: number) {
			const key = `/ca ${n(fill)} /CA ${n(stroke)}`;
			if (!alphas.has(key)) alphas.set(key, alphas.size);
			content.push(`/A${alphas.get(key)} gs`);
		},
		/** A straight or round colour run; the caller has already clipped to the shape. */
		shade(coords: number[], stops: Stop[], radial: boolean) {
			const step = (a: Stop, b: Stop) => `<< /FunctionType 2 /Domain [0 1] /C0 [${a.color.map(n).join(' ')}] /C1 [${b.color.map(n).join(' ')}] /N 1 >>`;
			const list = [{ ...stops[0], offset: 0 }, ...stops, { ...stops[stops.length - 1], offset: 1 }].filter((stop, i, all) => !i || stop.offset > all[i - 1].offset);
			const parts = list.slice(1).map((stop, i) => step(list[i], stop));
			const colors = parts.length === 1 ? parts[0] : `<< /FunctionType 3 /Domain [0 1] /Functions [${parts.join(' ')}] /Bounds [${list.slice(1, -1).map((stop) => n(stop.offset)).join(' ')}] /Encode [${parts.map(() => '0 1').join(' ')}] >>`;
			shadings.push(`<< /ShadingType ${radial ? 3 : 2} /ColorSpace /DeviceRGB /Coords [${coords.map(n).join(' ')}] /Function ${colors} /Extend [true true] >>`);
			content.push(`/S${shadings.length - 1} sh`);
		},
		image(picture: PdfImage, x: number, y: number, w: number, h: number) {
			images.push(picture);
			content.push(`q ${n(w)} 0 0 ${n(-h)} ${n(x)} ${n(y + h)} cm /I${images.length - 1} Do Q`);
		},
		async finish(): Promise<Uint8Array> {
			const encoder = new TextEncoder(), objects: (Uint8Array | string)[][] = [];
			const object = (...parts: (Uint8Array | string)[]) => objects.push(parts);
			const stream = async (dictionary: string, data: Uint8Array) => {
				const packed = await deflate(data);
				return object(`<< ${dictionary} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, packed, '\nendstream');
			};
			object('<< /Type /Catalog /Pages 2 0 R >>');
			object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
			object('');
			const scale = 0.75;
			await stream('', encoder.encode(`${scale} 0 0 ${-scale} 0 ${n(height * scale)} cm\n${content.join('\n')}`));
			const xobjects: string[] = [];
			for (const [i, picture] of images.entries()) {
				const size = `/Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} /BitsPerComponent 8`;
				const mask = picture.alpha ? await stream(`${size} /ColorSpace /DeviceGray`, picture.alpha) : 0;
				xobjects.push(`/I${i} ${await stream(`${size} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ''}`, picture.rgb)} 0 R`);
			}
			const states = [...alphas].map(([key, i]) => `/A${i} << ${key} >>`).join(' ');
			const shades = shadings.map((shading, i) => `/S${i} ${shading}`).join(' ');
			objects[2] = [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(width * scale)} ${n(height * scale)}] /Contents 4 0 R /Group << /S /Transparency /CS /DeviceRGB >> /Resources << /ExtGState << ${states} >> /Shading << ${shades} >> /XObject << ${xobjects.join(' ')} >> >> >>`];

			const chunks: Uint8Array[] = [], offsets: number[] = [];
			let length = 0;
			const write = (part: Uint8Array | string) => { const data = typeof part === 'string' ? encoder.encode(part) : part; chunks.push(data); length += data.length; };
			write('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
			objects.forEach((parts, i) => { offsets.push(length); write(`${i + 1} 0 obj\n`); parts.forEach(write); write('\nendobj\n'); });
			const table = length;
			write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`);
			write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
			const file = new Uint8Array(length);
			let at = 0;
			for (const chunk of chunks) { file.set(chunk, at); at += chunk.length; }
			return file;
		},
	};
}
