// extras/loggers/latex_visualizer/LaTeXVisualizer.tsx
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';

import { PluginHeader } from '@/components/common/PluginHeader';
import { goToSource } from '@/components/lab/goToSource';
import { explainProblem } from '@/components/lab/latexErrorHelp';
import { ProblemPlaces } from '@/components/lab/RepairReview';
import {
	diagnose,
	type DoctorFile,
	type Problem,
	tally,
} from '@/components/lab/reportDoctor';
import { readReportSources } from '@/components/lab/reportSources';
import UploadMissing from '@/components/lab/UploadMissing';
import { t } from '@/i18n';
import type { LoggerProps } from '@/plugins/PluginInterface';
import { fileStoreService } from '@/services/FileStoreService';
import { formatFileSize } from '@/utils/fileUtils';
import { PLUGIN_NAME, PLUGIN_VERSION } from './LaTeXVisualizerPlugin';
import '../shared/styles.css';

const LaTeXVisualizer: React.FC<LoggerProps> = ({ log, onLineClick }) => {
	const [files, setFiles] = useState<DoctorFile[]>([]);
	const [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all');

	// The log names few places. The rest are found by reading the report itself.
	useEffect(() => {
		let active = true;
		const id = fileStoreService.getCurrentProjectId();
		if (!log || !id) {
			setFiles([]);
			return;
		}
		readReportSources(id).then(
			({ sources }) => active && setFiles(sources),
			() => active && setFiles([]),
		);
		return () => {
			active = false;
		};
	}, [log]);

	const problems = useMemo(() => (log ? diagnose(log, files) : []), [log, files]);
	const count = tally(problems);
	const shown = problems.filter(
		(problem) => filter === 'all' || problem.severity === filter,
	);
	const several = files.filter((file) => /\.(tex|bib)$/i.test(file.path)).length > 1;

	const open = async (problem: Problem) => {
		const [place] = problem.places;
		if (place && !(await goToSource(place))) onLineClick?.(place.line, place.path);
	};
	const repair = (keys?: string[]) =>
		document.dispatchEvent(
			new CustomEvent('aztex-ai-fix-error', { detail: { keys, log } }),
		);

	const chip = (kind: 'error' | 'warning', number: number) => (
		<button
			type='button'
			className={`log-filter-count ${filter === kind ? 'active' : ''}`}
			data-kind={kind}
			aria-pressed={filter === kind}
			disabled={!number}
			onClick={() => setFilter((now) => (now === kind ? 'all' : kind))}
		>
			{kind === 'error'
				? t('{{count}} errors', { count: number })
				: t('{{count}} warnings', { count: number })}
		</button>
	);

	return (
		<div className='log-visualizer'>
			<PluginHeader
				fileName={t('{typesetter} Log', { typesetter: t('LaTeX') })}
				filePath={t('{typesetter} Compilation Output', {
					typesetter: t('LaTeX'),
				})}
				pluginName={PLUGIN_NAME}
				pluginVersion={PLUGIN_VERSION}
				tooltipInfo={[
					t('Total errors: {count}', { count: count.errors }),
					t('Total warnings: {count}', { count: count.warnings }),
					t('Log size: {size}', { size: log ? formatFileSize(log.length) : '0' }),
				]}
			/>

			<div className='log-visualizer-content'>
				{problems.length > 0 && (
					<div className='log-actions'>
						<button
							type='button'
							className='button primary'
							onClick={() => repair()}
						>
							{t('Fix all problems')}
						</button>
						<div className='log-filter-stats'>
							{chip('error', count.errors)}
							{chip('warning', count.warnings)}
						</div>
					</div>
				)}
				{shown.length === 0 ? (
					<div className='log-empty-state'>
						<div className='log-empty-icon'>✓</div>
						<div className='log-empty-title'>
							{t('No errors or warnings found.')}
						</div>
					</div>
				) : (
					<ul className='log-diagnostic-list ui-list' data-gap='md'>
						{shown.map((problem) => {
							const help = explainProblem(problem, files);
							const jump = problem.places.length > 0;
							return (
								<li
									key={problem.key}
									className={`log-diagnostic-item ${problem.severity} ${jump ? 'clickable' : ''}`}
									onClick={jump ? () => void open(problem) : undefined}
								>
									<div className='log-diagnostic-header'>
										<span className='log-diagnostic-type-badge'>
											{t(problem.severity)}
											{problem.count > 1 && (
												<span> × {problem.count}</span>
											)}
										</span>
										<ProblemPlaces problem={problem} several={several} />
									</div>
									<p className='log-diagnostic-message'>{help.explain}</p>
									{help.hint && (
										<p className='log-diagnostic-hint'>{help.hint}</p>
									)}
									{problem.entry.lineContent && (
										<pre className='ui-code-block' data-wrap='true'>
											{problem.entry.lineContent}
										</pre>
									)}
									<div
										className='log-diagnostic-actions'
										onClick={(event) => event.stopPropagation()}
									>
										{problem.missingFile &&
											!/\.(sty|cls|bst)$/i.test(problem.missingFile) && (
												<UploadMissing name={problem.missingFile} />
											)}
										<button
											type='button'
											className='button'
											onClick={() => repair([problem.key])}
										>
											{t('Fix with AI')}
										</button>
										<details>
											<summary>{t('Compiler message')}</summary>
											<pre className='ui-code-block' data-wrap='true'>
												{problem.messages.join('\n')}
											</pre>
										</details>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</div>
		</div>
	);
};

export default LaTeXVisualizer;
