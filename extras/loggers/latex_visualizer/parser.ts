// extras/loggers/latex_visualizer/parser.ts
import { t } from '@/i18n';

export interface ParsedError {
	type: 'error' | 'warning' | 'info';
	message: string;
	line?: number;
	file?: string;
	lineContent?: string;
	fullMessage?: string;
	/** Last line of the range, when the log gives one. */
	endLine?: number;
	/** What the diagnostic is about, when the log says so unambiguously. */
	kind?: DiagnosticKind;
	/** The key, label, file or characters it names. */
	names?: string[];
}

export type DiagnosticKind =
	| 'citation'
	| 'reference'
	| 'label'
	| 'file'
	| 'command'
	| 'character'
	| 'box'
	| 'font'
	| 'bibliography'
	| 'bib-entry'
	| 'runaway'
	| 'stopped'
	| 'summary'
	| 'rerun';

const DEFAULT_FILE = 'main.tex';
const LOG_WRAP_LIMIT = 79;

export function parseLatexLog(log: string): ParsedError[] {
	const transcript = extractCompilerOutput(log);
	const lines = preprocessLogLines(transcript).split('\n');
	const context = filesByLine(lines);

	const result: ParsedError[] = [...parseBibliographyLog(log)];

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const contextFile = context[i];

		const parsed =
			extractLatexError(lines, i, contextFile) ??
			extractRunawayArgument(lines, i, contextFile) ??
			extractGenericError(lines, i, contextFile) ??
			extractLatexWarning(lines, i, contextFile) ??
			extractPackageWarning(lines, i, contextFile) ??
			extractBoxWarning(line, contextFile) ??
			extractSimpleDiagnostic(line, contextFile);

		if (parsed) result.push(classify(parsed, lines, i));
	}

	return dedupeErrors(dropEchoes(result));
}

// The kind and the names decide where Aztex looks for the place in the source.
function classify(entry: ParsedError, lines: string[], i: number): ParsedError {
	if (entry.kind) return entry;
	const text = `${entry.message} ${entry.fullMessage ?? ''}`;
	const named = (kind: DiagnosticKind, name?: string): ParsedError => ({
		...entry,
		kind,
		...(name ? { names: [name] } : {}),
	});

	const file = text.match(/File [`'"]([^'"]+?)['"]? not found/);
	if (file) return named('file', file[1]);
	const citation = text.match(/Citation [`']([^']+)'/);
	if (citation) return named('citation', citation[1]);
	const reference = text.match(/(?:Hyper r|R)eference [`']([^']+)'/);
	if (reference) return named('reference', reference[1]);
	const label = text.match(/Label [`']([^']+)' multiply defined/);
	if (label) return named('label', label[1]);
	if (/There were (?:undefined|multiply)/.test(text)) return named('summary');
	if (/Rerun|may have changed/.test(text)) return named('rerun');
	if (/^Undefined control sequence/.test(entry.message)) {
		const command =
			entry.lineContent?.match(/\\([A-Za-z@]+|.)\s*$/)?.[1] ??
			lines
				.slice(i + 1, i + 4)
				.join('\n')
				.match(/^<[^>]+>[^\n]*?\\([A-Za-z@]+)\s*$/m)?.[1];
		return named('command', command);
	}
	if (/Emergency stop|Fatal error|job aborted/.test(text)) return named('stopped');
	if (/Font shape|Font Warning|font .* not (?:found|available|loadable)/i.test(text))
		return named('font');
	return entry;
}

// One mistake often makes TeX complain several times. Keep the message that names
// the mistake and drop the ones that only repeat its consequence.
function dropEchoes(entries: ParsedError[]): ParsedError[] {
	const has = (test: (entry: ParsedError) => boolean) => entries.some(test);
	const named = has(
		(e) => e.kind === 'citation' || e.kind === 'reference' || e.kind === 'label',
	);
	const failed = has((e) => e.type === 'error' && e.kind !== 'stopped');
	return entries.filter((entry) => {
		// The browser has no shell to escape to, so this can never be acted on.
		if (/Shell escape feature is not enabled/.test(entry.message)) return false;
		if (entry.kind === 'summary') return !named;
		if (entry.kind === 'stopped')
			return !failed && entry === entries.find((e) => e.kind === 'stopped');
		if (entry.kind === 'file' && entry.type === 'warning')
			return !has(
				(e) =>
					e.type === 'error' &&
					e.kind === 'file' &&
					e.names?.[0] === entry.names?.[0],
			);
		return true;
	});
}

function commandBlocks(log: string, command: RegExp): string[] {
	if (!log.includes('======') && !/^\$ /m.test(log)) return [];
	return log.split(/^======\s*$/m).filter((block) => command.test(block));
}

function extractCompilerOutput(log: string): string {
	const transcripts: string[] = [];

	for (const block of commandBlocks(log, /^\$ (?:pdflatex|xelatex|lualatex)/m)) {
		const logSection = sliceSection(block, 'LOG:');
		const stdoutSection = sliceSection(block, 'STDOUT:');
		const chosen = logSection && logSection.trim() ? logSection : stdoutSection;
		if (chosen?.trim()) transcripts.push(chosen);
	}

	return transcripts.length > 0 ? transcripts.join('\n') : log;
}

// BibTeX and Biber report on their own, and TeX never repeats the reason: a
// citation printed as [?] is explained only here.
function parseBibliographyLog(log: string): ParsedError[] {
	const block = commandBlocks(log, /^\$ (?:bibtex|biber)/m).pop();
	if (!block) return [];
	const own = sliceSection(block, 'LOG:');
	const lines = (
		own?.trim() ? own : (sliceSection(block, 'STDOUT:') ?? '')
	).split('\n');
	const result: ParsedError[] = [];
	const add = (
		type: ParsedError['type'],
		kind: DiagnosticKind,
		message: string,
		names?: string[],
		place?: { file: string; line: number },
	) => result.push({ type, kind, message, names, ...place });

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].replace(/^(?:WARN|ERROR) - /, (prefix) =>
			prefix.startsWith('W') ? 'Warning--' : 'Error--',
		);
		const missing = line.match(
			/I (?:didn't|did not) find a database entry for ["']([^"']+)["']/,
		);
		if (missing) {
			add('warning', 'citation', line.replace(/^Warning--/, ''), [missing[1]]);
			continue;
		}
		const unopened =
			line.match(/I couldn't open (?:database|style) file (\S+)/) ??
			line.match(/Cannot find '([^']+)'/);
		if (unopened) {
			add('error', 'file', line.replace(/^Error--/, ''), [unopened[1]]);
			continue;
		}
		const placed = line.match(/^(.*?)-{2,3}line (\d+) of file (\S+)$/);
		if (placed && !/\.aux$/.test(placed[3])) {
			const place = { file: placed[3], line: Number(placed[2]) };
			const previous = result[result.length - 1];
			// "Warning--string name ... is undefined" puts its place on the next line.
			if (!placed[1] && previous && !previous.line) {
				Object.assign(previous, place);
				continue;
			}
			add('error', 'bibliography', placed[1].trim(), undefined, place);
			continue;
		}
		const warning = line.match(/^Warning--(.+)$/);
		if (warning) {
			const entry = warning[1].match(/ in ([^\s,]+)$/);
			add(
				'warning',
				entry ? 'bib-entry' : 'bibliography',
				warning[1],
				entry ? [entry[1]] : undefined,
			);
			continue;
		}
		if (/^Error--/.test(line)) add('error', 'bibliography', line.slice(7));
	}
	return result;
}

function sliceSection(block: string, header: string): string | null {
	const match = block.match(new RegExp(`(?:^|\\n)${header}\\n`));
	if (match?.index === undefined) return null;
	const start = match.index + match[0].length;
	const after = block.slice(start);
	const end = after.search(
		/^(?:==|TEXMFLOG:|MISSFONTLOG:|STDOUT:|STDERR:)\s*$/m,
	);
	return end === -1 ? after : after.slice(0, end);
}

function dedupeErrors(errors: ParsedError[]): ParsedError[] {
	const seen = new Set<string>();
	const result: ParsedError[] = [];

	for (const error of errors) {
		const key = `${error.type}|${error.message}|${error.line ?? ''}|${error.file ?? ''}|${error.names?.join() ?? ''}`;
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(error);
	}

	return result;
}

function shouldJoinLines(currentLine: string, nextLine: string): boolean {
	if (!currentLine || !nextLine) return false;
	// TeX breaks these on purpose, at the exact spot where it stopped reading.
	if (/^(?:l\.\d+|<[^>]+>|!)/.test(currentLine)) return false;

	const trimmedNext = nextLine.trim();

	if (trimmedNext.match(/^l\.\d+/)) return false;

	if (currentLine.includes('bef') && trimmedNext.startsWith('ore ')) {
		return true;
	}

	if (
		currentLine.match(/[a-zA-Z]-?\s*$/) &&
		trimmedNext.match(/^[a-zA-Z]/) &&
		trimmedNext.length < 60 &&
		!trimmedNext.includes(':') &&
		!trimmedNext.startsWith('!') &&
		!trimmedNext.startsWith('Package') &&
		!trimmedNext.startsWith('LaTeX')
	) {
		return true;
	}

	return false;
}

function joinSplitLine(currentLine: string, nextLine: string): string {
	const trimmedNext = nextLine.trim();

	if (currentLine.includes('bef') && trimmedNext.startsWith('ore ')) {
		return currentLine.replace(/bef\s*$/, 'before ') + trimmedNext.substring(4);
	}

	if (currentLine.endsWith('-')) {
		return currentLine.slice(0, -1) + trimmedNext;
	}

	return currentLine.replace(/\s*$/, '') + trimmedNext;
}

function unwrapHardWrappedLines(log: string): string {
	const lines = log.split('\n');
	if (lines.length === 0) return log;

	const unwrapped = [lines[0]];
	for (let i = 1; i < lines.length; i++) {
		const prev = unwrapped[unwrapped.length - 1];
		if (prev.length === LOG_WRAP_LIMIT && !prev.endsWith('...')) {
			unwrapped[unwrapped.length - 1] = prev + lines[i];
		} else {
			unwrapped.push(lines[i]);
		}
	}

	return unwrapped.join('\n');
}

function preprocessLogLines(log: string): string {
	const lines = unwrapHardWrappedLines(log).split('\n');
	const processedLines: string[] = [];

	for (let i = 0; i < lines.length; i++) {
		const currentLine = lines[i];
		const nextLine = lines[i + 1];

		if (nextLine && shouldJoinLines(currentLine, nextLine)) {
			processedLines.push(joinSplitLine(currentLine, nextLine));
			i++;
		} else {
			processedLines.push(currentLine);
		}
	}

	return processedLines.join('\n');
}

// TeX prints "(" with a file name when it opens a file and ")" when it is done.
function filesByLine(lines: string[]): string[] {
	const stack: string[] = [];
	return lines.map((line, index) => {
		// These lines quote the report, whose own parentheses mean nothing here.
		const quoted =
			/^(?:l\.\d|Missing character)/.test(line) ||
			/^l\.\d/.test(lines[index - 1] ?? '') ||
			/^(?:Over|Under)full /.test(lines[index - 1] ?? '');
		for (let j = 0; j < line.length && !quoted; j++) {
			if (line[j] === '(') {
				const match = line
					.slice(j + 1)
					.match(/^(_?[^()\s]*\.(?:tex|sty|cls|def|fd|cfg|clo|ltx|bbl|aux))/);
				// Other parentheses are tracked too, or their ")" would close a file.
				stack.push(match ? reportPath(match[1]) : '');
			} else if (line[j] === ')') stack.pop();
		}
		for (let k = stack.length - 1; k >= 0; k--) if (stack[k]) return stack[k];
		return DEFAULT_FILE;
	});
}

// Files of the report are opened relative to it; those of TeX by absolute path.
function reportPath(path: string): string {
	return path.startsWith('/')
		? path.split('/').pop() || path
		: path.replace(/^\.\//, '');
}

function extractLatexError(
	lines: string[],
	i: number,
	contextFile: string,
): ParsedError | null {
	const line = lines[i];
	if (
		!line.startsWith('! LaTeX Error:') &&
		!line.startsWith('! Fatal Package') &&
		!line.startsWith('! Critical Package')
	) {
		return null;
	}

	const errorMessage = line.startsWith('! LaTeX Error:')
		? line.substring(14).trim()
		: line.substring(2).trim();
	let lineNumber: number | undefined;
	let lineContent: string | undefined;
	let fullMessage = errorMessage;
	let explained = false;

	for (let j = i + 1; j < Math.min(i + 30, lines.length); j++) {
		const nextLine = lines[j];
		if (nextLine.startsWith('! ')) break;

		const lineMatch = nextLine.match(/^l\.(\d+)\s*(.*)/);
		if (lineMatch) {
			lineNumber = Number.parseInt(lineMatch[1], 10);
			const content = lineMatch[2].trim();
			lineContent = content && content.length > 1 ? content : undefined;
			if (explained) break;
			continue;
		}
		// The standard help text adds nothing, but the line number comes after it.
		if (explained) continue;

		if (nextLine.startsWith('!  ==>')) {
			fullMessage += ` ${nextLine.substring(6).trim()}`;
			continue;
		}

		if (nextLine.startsWith('Type <return>')) continue;

		if (nextLine.startsWith('See ') || nextLine.startsWith('Transcript ')) {
			explained = true;
			continue;
		}

		if (nextLine.match(/^\s*\.{3,}\s*$/) || nextLine.trim() === '') {
			if (j > i + 5) explained = true;
			continue;
		}

		if (nextLine.match(/^\([^)]+\)\s+(.*)$/)) {
			const messageContent = nextLine.replace(/^\([^)]+\)\s+/, '').trim();
			if (messageContent) fullMessage += ` ${messageContent}`;
		} else if (
			nextLine.trim() &&
			!nextLine.startsWith('Type ') &&
			nextLine.trim() !== '}'
		) {
			const cleanLine = nextLine.trim();
			if (cleanLine.length > 0 && !cleanLine.match(/^[a-z]\.\d+/)) {
				fullMessage += ` ${cleanLine}`;
			}
		}
	}

	return {
		type: 'error',
		message: errorMessage,
		line: lineNumber,
		file: contextFile,
		lineContent,
		fullMessage: fullMessage.replace(/\s+/g, ' ').trim(),
	};
}

function extractRunawayArgument(
	lines: string[],
	i: number,
	contextFile: string,
): ParsedError | null {
	const line = lines[i];
	if (!line.startsWith('Runaway argument')) return null;

	let lineNumber: number | undefined;
	let lineContent: string | undefined;
	let fullMessage = line.trim();
	let message = 'Runaway argument';

	for (let j = i + 1; j < Math.min(i + 10, lines.length); j++) {
		// The "!" line after it names the command whose argument never ended.
		if (lines[j].startsWith('! ') && message === 'Runaway argument') {
			message = lines[j].slice(2).trim();
			continue;
		}
		const lineMatch = lines[j].match(/^l\.(\d+)\s*(.*)/);
		if (lineMatch) {
			lineNumber = Number.parseInt(lineMatch[1], 10);
			const content = lineMatch[2].trim();
			lineContent = content && content.length > 1 ? content : undefined;
			break;
		}
		const next = lines[j].trim();
		if (next && !next.startsWith('l.')) {
			fullMessage += ` ${next}`;
		}
	}

	return {
		type: 'error',
		message,
		kind: 'runaway',
		// The text TeX swallowed starts right after the unclosed brace.
		names: lines[i + 1]?.startsWith('{') ? [lines[i + 1]] : undefined,
		line: lineNumber,
		file: contextFile,
		lineContent,
		fullMessage: fullMessage.replace(/\s+/g, ' ').trim(),
	};
}

function extractGenericError(
	lines: string[],
	i: number,
	contextFile: string,
): ParsedError | null {
	const line = lines[i];
	if (!line.startsWith('! ') || line.startsWith('! LaTeX Error:')) return null;
	// Already reported together with the runaway text above it.
	if (
		lines
			.slice(Math.max(0, i - 4), i)
			.some((previous) => previous.startsWith('Runaway argument'))
	)
		return null;

	const errorMessage = line.substring(2).trim();
	let lineNumber: number | undefined;
	let lineContent: string | undefined;

	for (let j = i + 1; j < Math.min(i + 10, lines.length); j++) {
		const lineMatch = lines[j].match(/^l\.(\d+)\s*(.*)/);
		if (lineMatch) {
			lineNumber = Number.parseInt(lineMatch[1], 10);
			lineContent = lineMatch[2];
			break;
		}
	}

	return {
		type: 'error',
		message: errorMessage,
		line: lineNumber,
		file: contextFile,
		lineContent,
	};
}

function extractLatexWarning(
	lines: string[],
	i: number,
	contextFile: string,
): ParsedError | null {
	const line = lines[i];
	if (!line.includes('LaTeX Warning:') && !line.includes('LaTeX Font Warning:'))
		return null;

	const warningMatch = line.match(/LaTeX(?: Font)? Warning:\s*(.+)/);
	if (!warningMatch) return null;

	let fullMessage = warningMatch[1];
	let lineNumber: number | undefined;

	const fileLineMatch = fullMessage.match(/(.+?)\s+on input line (\d+)/);
	if (fileLineMatch) {
		fullMessage = fileLineMatch[1];
		lineNumber = Number.parseInt(fileLineMatch[2], 10);
	}

	const explicitFileMatch = fullMessage.match(
		/(.+?)\s+on page \d+ undefined on input line (\d+)/,
	);
	if (explicitFileMatch) {
		fullMessage = explicitFileMatch[1];
		lineNumber = Number.parseInt(explicitFileMatch[2], 10);
	}

	for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
		const trimmed = lines[j].trim();
		if (!trimmed) break;

		const contMatch = trimmed.match(/^\(Font\)\s*(.*)$/);
		if (contMatch) {
			const cont = contMatch[1];
			const contLineMatch = cont.match(/(.+?)\s+on input line (\d+)/);
			if (contLineMatch) {
				fullMessage += ` ${contLineMatch[1]}`;
				lineNumber = Number.parseInt(contLineMatch[2], 10);
			} else {
				fullMessage += ` ${cont}`;
			}
			continue;
		}

		if (
			!trimmed.match(/^[A-Z]/) &&
			!trimmed.includes('Warning:') &&
			!trimmed.includes('Error:')
		) {
			fullMessage += ` ${trimmed}`;
		} else {
			break;
		}
	}

	return {
		type: 'warning',
		message: fullMessage.replace(/\s+/g, ' ').trim(),
		line: lineNumber,
		file: contextFile,
	};
}

function extractPackageWarning(
	lines: string[],
	i: number,
	contextFile: string,
): ParsedError | null {
	const line = lines[i];
	if (!line.includes('Package') || !line.includes('Warning:')) return null;

	const packageWarningMatch = line.match(/Package\s+(\w+)\s+Warning:\s*(.+)/);
	if (!packageWarningMatch) return null;

	const packageName = packageWarningMatch[1];
	const prefixRegex = new RegExp(`(?:\\(${packageName}\\))*\\s*(.*)`, 'i');

	const messageParts = [`${packageName}: ${packageWarningMatch[2]}`];
	let lineNumber: number | undefined;

	const firstLineMatch = line.match(/on input line (\d+)/);
	if (firstLineMatch) lineNumber = Number.parseInt(firstLineMatch[1], 10);

	for (let j = i + 1; j < lines.length; j++) {
		const nextLine = lines[j];
		if (!nextLine.trim()) break;
		if (nextLine.includes('Warning:') || nextLine.includes('Error:')) break;

		const inputLineMatch = nextLine.match(/on input line (\d+)/);
		if (inputLineMatch) lineNumber = Number.parseInt(inputLineMatch[1], 10);

		const cleaned = nextLine.match(prefixRegex);
		if (cleaned?.[1]?.trim()) messageParts.push(cleaned[1].trim());
	}

	return {
		type: 'warning',
		message: messageParts.join(' ').replace(/\s+/g, ' ').trim(),
		line: lineNumber,
		file: contextFile,
	};
}

function extractBoxWarning(
	line: string,
	contextFile: string,
): ParsedError | null {
	const boxMatch = line.match(/(Over|Under)full\s+\\(h|v)box/);
	if (!boxMatch) return null;

	const lineRangeMatch = line.match(/at lines?\s+(\d+)(?:--(\d+))?/);
	const amount = line.match(/\(([\d.]+)pt too (?:wide|high)\)/)?.[1];

	return {
		type: 'warning',
		message: `${boxMatch[1]}full ${boxMatch[2]}box`,
		kind: 'box',
		names: amount ? [amount] : undefined,
		line: lineRangeMatch ? Number.parseInt(lineRangeMatch[1], 10) : undefined,
		...(lineRangeMatch?.[2] ? { endLine: Number(lineRangeMatch[2]) } : {}),
		file: contextFile,
	};
}

function extractSimpleDiagnostic(
	line: string,
	contextFile: string,
): ParsedError | null {
	if (
		line.includes('There were undefined references') ||
		(line.includes('Citation') && line.includes('undefined'))
	) {
		return {
			type: 'warning',
			kind: 'summary',
			message: t('Undefined references detected'),
			line: undefined,
			file: contextFile,
		};
	}

	if (line.includes('Missing character:')) {
		const charMatch = line.match(
			/Missing character: There is no (\S+)(?: \([^)]*\))? in font ([^\s:!]+)/,
		);
		if (charMatch) {
			return {
				type: 'warning',
				kind: 'character',
				names: [charMatch[1], charMatch[2]],
				message: t('Missing character: {missingChar}', {
					missingChar: charMatch[1],
				}),
				line: undefined,
				file: contextFile,
			};
		}
	}

	if (
		line.includes('Fatal error occurred') ||
		line.includes('Emergency stop')
	) {
		return {
			type: 'error',
			kind: 'stopped',
			message: t('Fatal compilation error - no output produced'),
			line: undefined,
			file: contextFile,
		};
	}

	if (line.includes('File') && line.includes('not found')) {
		const fileMatch = line.match(/File\s+['`"]([^'"]+)[''"]\s+not found/);
		if (fileMatch) {
			return {
				type: 'error',
				message: t('File not found: {missingFile}', {
					missingFile: fileMatch[1],
				}),
				line: undefined,
				file: contextFile,
			};
		}
	}

	return null;
}
