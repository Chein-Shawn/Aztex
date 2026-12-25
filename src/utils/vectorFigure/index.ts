import fontUrl from '../../../templates/superconductor/fonts/NotoSansTC-Regular.otf?url';
import { readFont, type OutlineFont } from './cffFont';
import { FIGURE_FONT, svgToPdf } from './svgToPdf';

export { UnsupportedDrawing } from './svgToPdf';

let loading: Promise<OutlineFont> | undefined;

function figureFont() {
	loading ??= (async () => {
		const response = await fetch(fontUrl);
		if (!response.ok) throw new Error(`Font download failed: ${response.status}`);
		const data = await response.arrayBuffer();
		document.fonts.add(await new FontFace(FIGURE_FONT, data.slice(0)).load());
		return readFont(data);
	})().catch((error) => { loading = undefined; throw error; });
	return loading;
}

/** Downloads the font ahead of the first save. */
export const prepareVectorPdf = () => figureFont().then(() => undefined);

export async function vectorPdf(svg: string): Promise<Uint8Array> {
	return svgToPdf(svg, await figureFont());
}
