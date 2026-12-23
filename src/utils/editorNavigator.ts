// src/utils/editorNavigator.ts
export type EditorTarget =
	| { kind: 'file'; fileId: string }
	| { kind: 'document'; documentId: string };

interface GotoOptions {
	line?: number;
	position?: number;
	column?: number;
	tabId?: string;
}

// Returns whether an open editor took the jump.
function dispatchGoto(target: EditorTarget | null, opts: GotoOptions): boolean {
	const detail = {
		...opts,
		fileId: target?.kind === 'file' ? target.fileId : undefined,
		documentId: target?.kind === 'document' ? target.documentId : undefined,
	};

	const eventName =
		opts.position !== undefined
			? 'codemirror-goto-char'
			: 'codemirror-goto-line';

	return !document.dispatchEvent(
		new CustomEvent(eventName, { detail, cancelable: true }),
	);
}

let stopWaiting: (() => void) | undefined;

// Jumps in the editor that shows the target. When that file is still being
// opened, the jump waits for it instead of being lost.
export function gotoEditor(
	target: EditorTarget | null,
	opts: GotoOptions,
	options?: { waitForReady?: boolean; timeoutMs?: number },
): void {
	stopWaiting?.();
	if (!target) {
		dispatchGoto(target, opts);
		return;
	}
	if (!options?.waitForReady && dispatchGoto(target, opts)) return;

	// A shared document has its text only once it is synchronised.
	const ready =
		target.kind === 'document' ? 'editor-ready-yjs' : 'editor-ready';
	let settle: ReturnType<typeof setTimeout> | undefined;
	const handler = (event: Event) => {
		const detail = (event as CustomEvent).detail;
		if (
			target.kind === 'file'
				? !detail.isEditingFile || detail.fileId !== target.fileId
				: detail.isEditingFile || detail.documentId !== target.documentId
		)
			return;
		stop();
		// Opening a tab also restores its old cursor; the jump comes after that.
		settle = setTimeout(() => dispatchGoto(target, opts), 80);
	};
	const fallback = setTimeout(() => {
		stop();
		dispatchGoto(target, opts);
	}, options?.timeoutMs ?? 5000);
	const stop = () => {
		document.removeEventListener(ready, handler);
		clearTimeout(fallback);
		if (stopWaiting === cancel) stopWaiting = undefined;
	};
	const cancel = () => {
		stop();
		clearTimeout(settle);
	};
	stopWaiting = cancel;
	document.addEventListener(ready, handler);
}

export function clickWhenReady(
	selectors: string[],
	options?: { timeoutMs?: number; intervalMs?: number },
): Promise<boolean> {
	const timeoutMs = options?.timeoutMs ?? 30000;
	const intervalMs = options?.intervalMs ?? 100;
	const deadline = Date.now() + timeoutMs;

	const tryClick = (): boolean => {
		for (const selector of selectors) {
			const element = document.querySelector(
				selector,
			) as HTMLButtonElement | null;
			if (element && !element.disabled) {
				element.click();
				return true;
			}
		}
		return false;
	};

	return new Promise((resolve) => {
		if (tryClick()) {
			resolve(true);
			return;
		}

		const interval = setInterval(() => {
			if (tryClick()) {
				clearInterval(interval);
				resolve(true);
			} else if (Date.now() >= deadline) {
				clearInterval(interval);
				resolve(false);
			}
		}, intervalMs);
	});
}
