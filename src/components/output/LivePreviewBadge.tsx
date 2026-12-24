import type React from 'react';
import { useSyncExternalStore } from 'react';

import { t } from '@/i18n';
import { type LiveState, livePreviewService } from '../../services/LivePreviewService';

// Says whether the pages are a quick preview or the finished PDF.
const LivePreviewBadge: React.FC = () => {
	const state = useSyncExternalStore(livePreviewService.subscribe, livePreviewService.getState);
	const texts: Record<LiveState, [string, string]> = {
		off: ['', ''],
		starting: [t('Preparing live preview'), t('Edits will appear here while you type.')],
		ready: [t('Full compile'), t('This is the finished PDF. Edits will appear here while you type.')],
		updating: [t('Live preview'), t('Updating…')],
		shown: [t('Live preview'), t('Page and citation numbers are updated by the next full compile. Downloads are always fully compiled.')],
		held: [t('Waiting for the text'), t('The text cannot be typeset as it is now, so the last good page stays on screen.')],
	};
	const [label, about] = texts[state];
	if (!label) return null;
	return (
		<span className='az-live-badge' data-state={state} role='status' title={about}>
			<i aria-hidden='true' />
			{label}
		</span>
	);
};

export default LivePreviewBadge;
