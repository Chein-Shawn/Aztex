// src/components/app/AuthApp.tsx
import type React from 'react';
import { useState } from 'react';

import { t } from '@/i18n';
import texlyreLogo from '../../assets/images/TeXlyre_notext.png';
import { useTheme } from '../../hooks/useTheme';
import { pushHash } from '../../utils/urlUtils';
import ImportAccount from '../auth/ImportAccount';
import Login from '../auth/Login';
import Register from '../auth/Register';
import PrivacyModal from '../common/PrivacyModal';
import ThemeToggleButton from '../settings/ThemeToggleButton';
import LanguageToggleButton from '../settings/LanguageToggleButton';
import FooterLinks from '../common/FooterLinks';
import ReportGuide from '../lab/ReportGuide';

interface AuthContainerProps {
	onAuthSuccess: () => void;
}

const AuthApp: React.FC<AuthContainerProps> = ({ onAuthSuccess }) => {
	const { currentThemePlugin, currentVariant } = useTheme();
	const [activeView, setActiveView] = useState<'start' | 'login' | 'register' | 'import'>(
		'start',
	);
	const [showPrivacy, setShowPrivacy] = useState(false);

	const switchToLogin = () => {
		setActiveView('login');
	};

	const switchToRegister = () => {
		setActiveView('register');
	};

	const switchToImport = () => {
		setActiveView('import');
	};

	return (
		<div className={`auth-container ${currentThemePlugin?.id || 'default'}`}>
			<div className='lab-auth-intro'>
				<a className='lab-brand' href='https://www.vocaldive.com/'>VocalDive <span>Lab</span></a>
				<h1>{t('Less setup. More writing.')}</h1>
				<p>{t('A shared desk for your LaTeX reports. Everyone edits together and compiles on their own computer.')}</p>
			</div>
			<div
				className='auth-box ui-card'
				data-surface='secondary'
				data-radius='lg'
			>
				<div className='auth-header'>
					<div className='auth-logo-wrapper'>
						<img
							src={texlyreLogo}
							className='auth-logo'
							alt={t('TeXlyre logo')}
						/>
					</div>
					<h1>VocalDive Lab</h1>
					<div className='auth-header-controls ui-actions'>
						<LanguageToggleButton className='auth-language-toggle' />
						<ThemeToggleButton className='auth-theme-toggle' />
					</div>
				</div>

				{activeView === 'start' ? <div className='lab-start'>
					<h2>{t('Welcome to your report workspace')}</h2>
					<p>{t('Create a workspace in this browser. No email is needed. Your reports stay here until you share or back them up.')}</p>
					<button type='button' className='button primary' onClick={switchToRegister}>{t('Create my workspace')}</button>
					<button type='button' className='button' onClick={switchToLogin}>{t('Open an existing workspace')}</button>
					<button type='button' className='button' onClick={switchToImport}>{t('Restore a workspace backup')}</button>
					<p className='lab-note'>{t('Clearing browser data can erase local reports. Connect Git backup before relying on this workspace.')}</p>
				</div> : activeView === 'login' ? (
					<Login
						onLoginSuccess={onAuthSuccess}
						onSwitchToRegister={switchToRegister}
						onSwitchToImport={switchToImport}
					/>
				) : activeView === 'register' ? (
					<Register
						onRegisterSuccess={onAuthSuccess}
						onSwitchToLogin={switchToLogin}
						onShowPrivacy={() => setShowPrivacy(true)}
					/>
				) : (
					<ImportAccount
						onImportSuccess={onAuthSuccess}
						onSwitchToLogin={switchToLogin}
					/>
				)}

				<div
					className='ui-message'
					data-tone='info'
					data-density='compact'
					data-align='center'
				>
					<p>
						{t(
							'Your account and projects stay private in this browser. TeXlyre is',
						)}
						&nbsp;
						<a
							href='https://www.inkandswitch.com/essay/local-first/'
							target='_blank'
							rel='noreferrer'
						>
							{t('local-first')}
						</a>
						.
					</p>
				</div>
			</div>
			<ReportGuide />
			<footer>
				<FooterLinks
					onShowPrivacy={() => {
						pushHash('privacy-policy');
						setShowPrivacy(true);
					}}
				/>
			</footer>

			<PrivacyModal
				isOpen={showPrivacy}
				onClose={() => {
					setShowPrivacy(false);
					if (window.location.hash === '#privacy-policy') {
						history.back();
					}
				}}
			/>
		</div>
	);
};

export default AuthApp;
