// Marks the line a jump landed on with a coloured frame for a moment.
import {
	EditorSelection,
	StateEffect,
	StateField,
	type Extension,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';

const DURATION = 2000;
const setFlash = StateEffect.define<number | null>();
const line = Decoration.line({ class: 'az-jump-flash' });
const flashField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, transaction) {
		let next = value.map(transaction.changes);
		for (const effect of transaction.effects)
			if (effect.is(setFlash))
				next =
					effect.value === null
						? Decoration.none
						: Decoration.set([
								line.range(transaction.newDoc.lineAt(effect.value).from),
							]);
		return next;
	},
	provide: (field) => EditorView.decorations.from(field),
});
const timers = new WeakMap<EditorView, ReturnType<typeof setTimeout>>();

export function jumpTo(view: EditorView, position: number): void {
	const install: StateEffect<Extension>[] = view.state.field(flashField, false)
		? []
		: [StateEffect.appendConfig.of(flashField)];
	view.dispatch({
		selection: EditorSelection.cursor(position),
		effects: [
			...install,
			setFlash.of(position),
			EditorView.scrollIntoView(position, { y: 'center' }),
		],
	});
	view.focus();
	clearTimeout(timers.get(view));
	timers.set(
		view,
		setTimeout(() => {
			if (view.dom.isConnected) view.dispatch({ effects: setFlash.of(null) });
		}, DURATION),
	);
}
