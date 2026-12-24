import { useMemo } from 'react';

import { t } from '@/i18n';
import { useFileTree } from '../../hooks/useFileTree';
import type { Document } from '../../types/documents';
import type { FileNode } from '../../types/files';
import { FileTextIcon } from '../common/Icons';

/** Shared text whose file is gone. It is not part of the PDF, but nobody should lose it. */
export function textsWithoutFile(documents: Document[], tree: FileNode[]): Document[] {
	const used = new Set<string>();
	const walk = (nodes: FileNode[]) => {
		for (const node of nodes) {
			if (node.documentId && !node.isDeleted) used.add(node.documentId);
			if (node.children) walk(node.children);
		}
	};
	walk(tree);
	return documents.filter((item) => !used.has(item.id));
}

export default function UnfiledTexts({
	documents,
	selectedDocId,
	onSelectDocument,
}: {
	documents: Document[];
	selectedDocId: string | null;
	onSelectDocument: (id: string) => void;
}) {
	const { fileTree, isLoading } = useFileTree();
	const left = useMemo(
		() => (isLoading || !fileTree.length ? [] : textsWithoutFile(documents, fileTree)),
		[documents, fileTree, isLoading],
	);
	if (!left.length) return null;
	return (
		<section className='az-unfiled'>
			<h4 title={t('This text is not in any file, so it does not appear in the PDF. Open it to keep it or remove it.')}>
				{t('Text without a file')}
			</h4>
			{left.map((item) => (
				<div
					key={item.id}
					className={`file-node ${selectedDocId === item.id ? 'selected' : ''}`}
					role='button'
					tabIndex={0}
					onClick={() => onSelectDocument(item.id)}
					onKeyDown={(event) => {
						if (event.key === 'Enter') onSelectDocument(item.id);
					}}
				>
					<span className='file-icon'>
						<FileTextIcon />
					</span>
					<span className='file-name'>{item.name.replace(/^\/+/, '')}</span>
				</div>
			))}
		</section>
	);
}
