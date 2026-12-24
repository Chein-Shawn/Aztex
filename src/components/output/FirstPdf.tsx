// Fills the empty PDF pane while the first compile fetches the TeX files.
import type React from 'react';
import { useEffect, useState } from 'react';

import { t } from '@/i18n';
import DemoClip from '../lab/DemoClip';

const FirstPdf: React.FC = () => {
	const [percent, setPercent] = useState<number>();
	useEffect(() => {
		const progress = (event: Event) =>
			setPercent((event as CustomEvent<{ percent: number }>).detail.percent);
		document.addEventListener('busytex-download-progress', progress);
		return () =>
			document.removeEventListener('busytex-download-progress', progress);
	}, []);
	const loading = percent !== undefined && percent < 100;
	return (
		<div className='az-first-pdf'>
			<div role='status'>
				<strong>{t('Preparing your first PDF')}</strong>
				<span>
					{loading
						? t('Downloading LaTeX files: {{percent}}%', {
								percent: Math.round(percent),
							})
						: t('You can already write. Later compiles are much faster.')}
				</span>
			</div>
			<progress
				max={100}
				value={loading ? percent : undefined}
				aria-label={t('Preparing your first PDF')}
			/>
			<DemoClip />
		</div>
	);
};

export default FirstPdf;
