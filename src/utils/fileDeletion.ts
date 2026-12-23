import type { FileNode } from '../types/files';

/** Everything a deletion takes away: the chosen files, and what is inside chosen folders. */
export function deletionTargets(all: FileNode[], ids: string[]): FileNode[] {
	const chosen = all.filter((file) => ids.includes(file.id));
	const folders = chosen
		.filter((file) => file.type === 'directory')
		.map((folder) => `${folder.path.replace(/\/$/, '')}/`);
	return all.filter(
		(file) =>
			chosen.includes(file) ||
			folders.some((folder) => file.path.startsWith(folder)),
	);
}

export interface FilesDeletedDetail {
	fileIds: string[];
	documentIds: string[];
	mainFile?: string;
}
export const filesDeletedEvent = 'aztex-files-deleted';
