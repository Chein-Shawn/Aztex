// Shown only when this browser lost its local identity while the page was open.
import { t } from '@/i18n';

export default function SessionEnded() {
	return (
		<div className='ui-loading-state' data-fill='true' role='alert'>
			<p>{t('This page lost its sign-in. Your reports are safe.')}</p>
			<a className='button primary' href={`${__BASE_PATH__}/`}>
				{t('Back to Aztex')}
			</a>
		</div>
	);
}
