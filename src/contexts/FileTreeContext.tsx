// src/contexts/FileTreeContext.tsx
import { nanoid } from 'nanoid';
import type React from 'react';
import {
	type ReactNode,
	createContext,
	useCallback,
	useEffect,
	useRef,
	useState,
} from 'react';

import { t } from '@/i18n';
import { createNamedLogger } from '@/logging';
import { useCollab } from '../hooks/useCollab';
import {cloudProject} from '../components/lab/cloudRuntime';
import { chooseMainTexFile } from '../services/AutomaticLaTeXCompiler';
import {linkCloudFile} from '../components/lab/cloudProjects';
import { useSettings } from '../hooks/useSettings';
import { autoSaveService } from '../services/AutoSaveService';
import { collabService } from '../services/CollabService';
import { fileConflictPromptService } from '../services/FileConflictPromptService';
import { fileOperationNotificationService } from '../services/FileOperationNotificationService';
import { fileStoreService } from '../services/FileStoreService';
import type { DocumentList } from '../types/documents';
import type { FileNode, FileTreeContextType } from '../types/files';
import type { YjsDocUrl } from '../types/yjs';
import { duplicateKeyDetectionService } from '../services/DuplicateKeyDetectionService';
import {
	getMimeType,
	isBinaryFile,
	isTemporaryFile,
	stringToArrayBuffer,
} from '../utils/fileUtils';
import { batchExtractArchive } from '../utils/archiveUtils';
import {
	type FilesDeletedDetail,
	deletionTargets,
	filesDeletedEvent,
} from '../utils/fileDeletion';

const moduleLog = createNamedLogger('FileTreeContext');

export const FileTreeContext = createContext<FileTreeContextType | null>(null);

interface FileTreeProviderProps {
	children: ReactNode;
	docUrl: YjsDocUrl;
}

export const FileTreeProvider: React.FC<FileTreeProviderProps> = ({
	children,
	docUrl,
}) => {
	const { data: doc, changeData: changeDoc } = useCollab<DocumentList>();
	const { getSetting } = useSettings();
	const [fileTree, setFileTree] = useState<FileNode[]>([]);
	const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const storageInitialized = useRef(false);

	const enableFileSystemDragDrop =
		(getSetting('file-tree-filesystem-drag-drop')?.value as boolean) ?? true;
	const enableInternalDragDrop =
		(getSetting('file-tree-internal-drag-drop')?.value as boolean) ?? true;

	useEffect(() => {
		// This starts duplicate detection when file tree is loaded to avoid idb conflicts storing with same key
		if (!isLoading && fileTree.length > 0) {
			duplicateKeyDetectionService.start();
		}

		return () => {
			duplicateKeyDetectionService.stop();
		};
	}, [isLoading, fileTree]);

	useEffect(() => {
		if (!storageInitialized.current && docUrl) {
			const initFileStorage = async () => {
				try {
					await fileStoreService.initialize(docUrl);
					storageInitialized.current = true;
					const tree = await fileStoreService.buildFileTree();
					setFileTree(tree);
					setIsLoading(false);
				} catch (error) {
					moduleLog.error('Failed to initialize file storage:', error);
					setIsLoading(false);
				}
			};
			initFileStorage();
		}
	}, [docUrl]);

	const refreshFileTree = useCallback(async () => {
		try {
			const tree = await fileStoreService.buildFileTree();
			setFileTree(tree);
			return tree;
		} catch (error) {
			moduleLog.error('Error refreshing file tree:', error);
			return [];
		}
	}, []);

	const selectFile = useCallback((fileId: string | null) => {
		setSelectedFileId(fileId);
	}, []);

	const uploadFiles = useCallback(
		async (
			files: FileList | File[],
			currentPath: string,
			targetDirectoryId?: string,
		) => {
			setIsLoading(true);
			let targetPath = currentPath;
			try {
				if (targetDirectoryId) {
					const targetDir = await fileStoreService.getFile(targetDirectoryId);
					if (targetDir && targetDir.type === 'directory') {
						targetPath = targetDir.path;
					}
				}

				const filesToProcess: FileNode[] = [];

				for (let i = 0; i < files.length; i++) {
					const file = files[i];
					const filePath =
						targetPath === '/' ? `/${file.name}` : `${targetPath}/${file.name}`;
					const fileContent = await file.arrayBuffer();
					const mimeType = getMimeType(file.name);
					const binary = isBinaryFile(file.name);
					const rawFile: FileNode = {
						id: nanoid(),
						name: file.name,
						path: filePath,
						type: 'file',
						content: fileContent,
						lastModified: file.lastModified,
						size: file.size,
						mimeType,
						isBinary: binary,
					};
					filesToProcess.push(rawFile);
				}

				try {
					await fileStoreService.batchStoreFiles(filesToProcess);
				} catch (error) {
					if (
						error instanceof Error &&
						error.message === t('File operation cancelled by user')
					) {
						return;
					}
					throw error;
				}

				await refreshFileTree();
			} catch (error) {
				moduleLog.error('Error uploading files:', error);
			} finally {
				setIsLoading(false);
			}
		},
		[refreshFileTree],
	);

	const extractArchiveFile = useCallback(
		async (zipFile: File, targetPath: string) => {
			const operationId = `extract-${Date.now()}`;

			try {
				fileOperationNotificationService.showLoading(
					operationId,
					t('Extracting {fileName}...', {
						fileName: zipFile.name,
					}),
				);

				const { files: extractedFiles, directories } =
					await batchExtractArchive(zipFile, targetPath);

				fileOperationNotificationService.updateProgress(
					operationId,
					t('Processing {count} files...', {
						count: extractedFiles.length,
					}),
				);

				const allFiles = [...directories, ...extractedFiles];
				await fileStoreService.batchStoreFiles(allFiles);

				fileOperationNotificationService.showSuccess(
					operationId,
					t('Successfully extracted {count} files', {
						count: extractedFiles.length,
					}),
				);

				await refreshFileTree();
			} catch (error) {
				fileOperationNotificationService.showError(
					operationId,
					t('Failed to extract ZIP: {error}', {
						error: error instanceof Error ? error.message : String(error),
					}),
				);
				throw error;
			}
		},
		[refreshFileTree],
	);

	const storeZipFile = useCallback(
		async (zipFile: File, targetPath: string) => {
			try {
				const filePath =
					targetPath === '/'
						? `/${zipFile.name}`
						: `${targetPath}/${zipFile.name}`;
				const fileContent = await zipFile.arrayBuffer();
				const mimeType = 'application/zip';

				const rawFile: FileNode = {
					id: nanoid(),
					name: zipFile.name,
					path: filePath,
					type: 'file',
					content: fileContent,
					lastModified: zipFile.lastModified,
					size: zipFile.size,
					mimeType,
					isBinary: true,
				};

				await fileStoreService.storeFile(rawFile);
				await refreshFileTree();
			} catch (error) {
				if (
					error instanceof Error &&
					error.message !== t('File operation cancelled by user')
				) {
					moduleLog.error('Failed to store ZIP file:', error);
					throw error;
				}
			}
		},
		[refreshFileTree],
	);

	const setupFileSyncListener = useCallback(
		(documentId: string, fileId: string) => {
			const mapping = { documentId, fileId };
			const mappingKey = `file-sync-${documentId}`;
			sessionStorage.setItem(mappingKey, JSON.stringify(mapping));
		},
		[],
	);

	const linkFileToDocument = useCallback(
		async (fileId: string, documentId?: string, copyWithoutPrompt = false) => {
			try {
				if (!fileStoreService.db) await fileStoreService.initialize();
				const file = await fileStoreService.getFile(fileId);
				if (file && changeDoc && doc) {
					if (cloudProject(docUrl)) {
						const id = await linkCloudFile(docUrl.slice(4), file.path);
						await fileStoreService.storeFile({...file,documentId:id},{showConflictDialog:false});
						changeDoc(d=>{
							if(!d.documents)d.documents=[];
							if(!d.documents.some(item=>item.id===id))d.documents.push({id,name:file.path,content:'',createdAt:Date.now()});
							d.currentDocId=id;
						});
						setupFileSyncListener(id,fileId);
						await refreshFileTree();
						document.dispatchEvent(new CustomEvent('document-linked',{detail:{documentId:id}}));
						return;
					}
					const linkConfirmation =
						copyWithoutPrompt ? 'link-with-copy' : await fileConflictPromptService.confirmLink(file);

					if (linkConfirmation === 'cancel') {
						return;
					}

					const shouldCopyContent = linkConfirmation === 'link-with-copy';
					let textContent = '';

					if (shouldCopyContent) {
						const fileContent = await fileStoreService.getFile(fileId);
						if (fileContent?.content instanceof ArrayBuffer) {
							textContent = new TextDecoder().decode(fileContent.content);
						} else if (typeof fileContent?.content === 'string') {
							textContent = fileContent.content;
						}
					} else {
						file.content = stringToArrayBuffer('');
						await fileStoreService.storeFile(file, {
							showConflictDialog: false,
						});
					}

					let createdDocId: string | null = null;

					changeDoc((d) => {
						const docIndex =
							d.documents?.findIndex((doc) => doc.name === file.path) ?? -1;
						if (docIndex >= 0) {
							d.currentDocId = d.documents[docIndex].id;
							createdDocId = d.documents[docIndex].id;
						} else {
							if (!d.documents) d.documents = [];
							const newDocId = Math.random().toString(36).substring(2, 15);
							d.documents.push({
								id: newDocId,
								name: file.path,
								content: '',
								createdAt: Date.now(),
							});
							d.currentDocId = newDocId;
							createdDocId = newDocId;
						}
					});

					file.documentId = documentId ?? createdDocId ?? undefined;
					await fileStoreService.storeFile(file, {
						showConflictDialog: false,
					});

					if (createdDocId && shouldCopyContent && textContent) {
						const projectId = docUrl.startsWith('yjs:')
							? docUrl.slice(4)
							: docUrl;
						const collectionName = `yjs_${createdDocId}`;

						const signalingServers =
							(getSetting('collab-signaling-servers')?.value as
								| string
								| undefined) ?? 'ws://ywebrtc.localhost:8082/';
						const awarenessTimeout =
							(getSetting('collab-awareness-timeout')?.value as
								| number
								| undefined) ?? 30;
						const autoReconnect =
							(getSetting('collab-auto-reconnect')?.value as
								| boolean
								| undefined) ?? false;

						const serversToUse = signalingServers
							.split(',')
							.map((s) => s.trim());

						const { doc: newYDoc } = collabService.connect(
							projectId,
							collectionName,
							{
								signalingServers: serversToUse,
								autoReconnect,
								awarenessTimeout: awarenessTimeout * 1000,
							},
						);

						const container = collabService.getDocContainer(
							projectId,
							collectionName,
						);
						if (container?.persistence) {
							await new Promise<void>((resolve) => {
								const timeout = setTimeout(resolve, 2000);
								if (container.persistence.synced) {
									clearTimeout(timeout);
									resolve();
									return;
								}
								container.persistence.once('synced', () => {
									clearTimeout(timeout);
									resolve();
								});
							});
						}

						newYDoc.transact(() => {
							const ytext = newYDoc.getText('codemirror');
							if (ytext.length === 0) {
								ytext.insert(0, textContent);
							}
						});

						await new Promise((resolve) => setTimeout(resolve, 500));
						collabService.disconnect(projectId, collectionName);

						setupFileSyncListener(createdDocId, fileId);
					}

					await refreshFileTree();
					if (createdDocId) {
						const event = new CustomEvent('document-linked', {
							detail: { documentId: createdDocId },
						});
						document.dispatchEvent(event);
					}
				}
			} catch (error) {
				if (
					error instanceof Error &&
					error.message === t('Link operation cancelled by user')
				) {
					return;
				}
				moduleLog.error('Error linking file to document:', error);
			}
		},
		[
			changeDoc,
			doc,
			refreshFileTree,
			docUrl,
			setupFileSyncListener,
			getSetting,
		],
	);

	const unlinkFileFromDocument = useCallback(
		async (fileId: string) => {
			try {
				if (!fileStoreService.db) await fileStoreService.initialize();
				const file = await fileStoreService.getFile(fileId);
				if (file?.documentId && changeDoc && doc) {
					const unlinkConfirmation =
						await fileConflictPromptService.confirmUnlink(file);

					if (unlinkConfirmation === 'cancel') {
						return;
					}

					file.documentId = undefined;
					await fileStoreService.storeFile(file, {
						showConflictDialog: false,
					});
					changeDoc((d) => {
						if (!d.documents) return;
						const docIndex = d.documents.findIndex(
							(doc) => doc.name === file.path,
						);
						if (docIndex >= 0) {
							d.documents.splice(docIndex, 1);
						}
					});
				}
				await refreshFileTree();
				document.dispatchEvent(new CustomEvent('refresh-file-tree'));
				if (file?.path) {
					document.dispatchEvent(
						new CustomEvent('navigate-to-compiled-file', {
							detail: { filePath: file.path },
						}),
					);
				}
			} catch (error) {
				if (
					error instanceof Error &&
					error.message === t('Unlink operation cancelled by user')
				) {
					return;
				}
				moduleLog.error('Error unlinking file from document:', error);
			}
		},
		[changeDoc, doc, refreshFileTree],
	);

	const createDirectory = useCallback(
		async (name: string, path: string) => {
			if (!name) return;
			try {
				const dirPath = path === '/' ? `/${name}` : `${path}/${name}`;
				const directory: FileNode = {
					id: nanoid(),
					name,
					path: dirPath,
					type: 'directory',
					lastModified: Date.now(),
				};
				await fileStoreService.storeFile(directory);
				await refreshFileTree();
			} catch (error) {
				if (
					error instanceof Error &&
					error.message !== t('File operation cancelled by user')
				) {
					moduleLog.error('Error creating directory:', error);
				}
			}
		},
		[refreshFileTree],
	);

	const batchDeleteFiles = useCallback(
		async (fileIds: string[]) => {
			const operationId = `batch-delete-${Date.now()}`;
			try {
				await autoSaveService.flushPendingSaves();
				const present = await fileStoreService.getAllFiles(false, false, true);
				const targets = deletionTargets(present, fileIds);
				if (targets.length === 0) return;

				// Undo covers every other file; losing the main one stops the report.
				const mainFile =
					doc?.projectMetadata?.mainFile ??
					chooseMainTexFile(
						present.flatMap(({ path, content, type }) =>
							type === 'file' && content !== undefined && /\.(tex|ltx|latex)$/i.test(path)
								? [
										{
											path,
											content:
												typeof content === 'string'
													? content
													: new TextDecoder().decode(content),
										},
									]
								: [],
						),
					);
				if (targets.some((file) => file.path === mainFile)) {
					const answer =
						await fileConflictPromptService.confirmBatchDelete(targets);
					if (answer === 'cancel') return;
				}

				const targetIds = targets.map((file) => file.id);
				const documentIds = targets.flatMap((file) => file.documentId ?? []);
				const documents = (doc?.documents ?? []).filter((entry) =>
					documentIds.includes(entry.id),
				);
				const temporary = targets.filter((file) => isTemporaryFile(file.path));
				const lasting = targets.filter((file) => !isTemporaryFile(file.path));
				for (const [files, hardDelete] of [
					[lasting, false],
					[temporary, true],
				] as const) {
					if (files.length === 0) continue;
					await fileStoreService.batchDeleteFiles(
						files.map((file) => file.id),
						{ showDeleteDialog: false, allowLinkedFileDelete: true, hardDelete },
					);
				}
				document.dispatchEvent(
					new CustomEvent<FilesDeletedDetail>(filesDeletedEvent, {
						detail: { fileIds: targetIds, documentIds, mainFile },
					}),
				);
				if (documents.length > 0 && changeDoc) {
					changeDoc((d) => {
						for (const { id } of documents) {
							const index = d.documents?.findIndex((entry) => entry.id === id);
							if (index >= 0) d.documents.splice(index, 1);
						}
					});
				}

				if (selectedFileId && targetIds.includes(selectedFileId)) {
					setSelectedFileId(null);
				}
				await refreshFileTree();

				const undo = async () => {
					try {
						await fileStoreService.batchStoreFiles(
							lasting.map((file) => ({ ...file, isDeleted: false })),
							{ showConflictDialog: false, preserveTimestamp: true },
						);
						if (documents.length > 0 && changeDoc) {
							changeDoc((d) => {
								for (const entry of documents) {
									if (!d.documents.some(({ id }) => id === entry.id)) {
										d.documents.push({ ...entry });
									}
								}
							});
						}
						await refreshFileTree();
						document.dispatchEvent(new CustomEvent('refresh-file-tree'));
					} catch (error) {
						moduleLog.error('Error restoring deleted files:', error);
						fileOperationNotificationService.showError(
							operationId,
							t('Could not restore the files. Use version history instead.'),
						);
					}
				};
				const shown = lasting.filter((file) => file.type === 'file');
				if (lasting.length === 0) return;
				document.dispatchEvent(
					new CustomEvent('toast-notification', {
						detail: {
							type: 'success',
							message:
								lasting.length === 1 || shown.length === 1
									? t('Deleted {{fileName}}', {
											fileName: (shown[0] ?? lasting[0]).name,
										})
									: t('Deleted {{count}} files', {
											count: shown.length,
										}),
							operationId,
							duration: 10000,
							actions: [
								{
									label: t('Undo'),
									variant: 'primary',
									onClick: () => void undo(),
								},
							],
						},
					}),
				);
			} catch (error) {
				moduleLog.error('Error in batch delete:', error);
				fileOperationNotificationService.showError(
					operationId,
					t('Failed to delete files: {error}', {
						error: error instanceof Error ? error.message : String(error),
					}),
				);
			}
		},
		[refreshFileTree, selectedFileId, doc, changeDoc],
	);

	const batchMoveFiles = useCallback(
		async (
			moveOperations: Array<{
				fileId: string;
				targetPath: string;
				newName?: string;
			}>,
		) => {
			try {
				const operationId = `batch-move-${Date.now()}`;

				fileOperationNotificationService.showLoading(
					operationId,
					t('Moving {count} files...', {
						count: moveOperations.length,
					}),
				);

				await autoSaveService.flushPendingSaves();

				const movedIds = await fileStoreService.batchMoveFiles(moveOperations);

				fileOperationNotificationService.showSuccess(
					operationId,
					t('Successfully moved {count} files', {
						count: movedIds.length,
					}),
				);

				await refreshFileTree();
				return movedIds;
			} catch (error) {
				const operationId = `batch-move-${Date.now()}`;
				fileOperationNotificationService.showError(
					operationId,
					t('Failed to move files: {error}', {
						error: error instanceof Error ? error.message : String(error),
					}),
				);

				if (
					error instanceof Error &&
					error.message !== t('File operation cancelled by user')
				) {
					moduleLog.error('Error in batch move:', error);
				}
				throw error;
			}
		},
		[refreshFileTree],
	);

	const batchUnlinkFiles = useCallback(
		async (fileIds: string[]) => {
			try {
				const operationId = `batch-unlink-${Date.now()}`;

				fileOperationNotificationService.showLoading(
					operationId,
					t('Unlinking {count} files...', {
						count: fileIds.length,
					}),
				);

				await fileStoreService.batchUnlinkFiles(fileIds);

				if (changeDoc && doc) {
					const files = await Promise.all(
						fileIds.map((fileId) => fileStoreService.getFile(fileId)),
					);

					changeDoc((d) => {
						if (!d.documents) return;

						files.forEach((file) => {
							if (file) {
								const docIndex = d.documents?.findIndex(
									(doc) => doc.name === file.path,
								);
								if (docIndex >= 0) {
									d.documents?.splice(docIndex, 1);
								}
							}
						});
					});
				}

				fileOperationNotificationService.showSuccess(
					operationId,
					t('Successfully unlinked {count} files', {
						count: fileIds.length,
					}),
				);

				await refreshFileTree();
				document.dispatchEvent(new CustomEvent('refresh-file-tree'));
			} catch (error) {
				const operationId = `batch-unlink-${Date.now()}`;
				fileOperationNotificationService.showError(
					operationId,
					t('Failed to unlink files: {error}', {
						error: error instanceof Error ? error.message : String(error),
					}),
				);

				if (
					error instanceof Error &&
					error.message !== t('Unlink operation cancelled by user')
				) {
					moduleLog.error('Error in batch unlink:', error);
				}
				throw error;
			}
		},
		[changeDoc, doc, refreshFileTree],
	);

	const deleteFileOrDirectory = useCallback(
		async (id: string) => {
			await batchDeleteFiles([id]);
		},
		[batchDeleteFiles],
	);

	const getFileContent = useCallback(async (fileId: string) => {
		try {
			const file = await fileStoreService.getFile(fileId);
			return file?.content;
		} catch (error) {
			moduleLog.error('Error getting file content:', error);
			return undefined;
		}
	}, []);

	const getFile = useCallback(async (fileId: string) => {
		try {
			return await fileStoreService.getFile(fileId);
		} catch (error) {
			moduleLog.error('Error getting file:', error);
			return undefined;
		}
	}, []);

	const moveFileOrDirectory = useCallback(
		async (sourceId: string, targetPath: string) => {
			try {
				const sourceFile = await fileStoreService.getFile(sourceId);
				if (!sourceFile) {
					moduleLog.error('Source file not found');
					return;
				}

				moduleLog.info(
					`Moving ${sourceFile.name} from ${sourceFile.path} to directory ${targetPath}`,
				);

				await autoSaveService.flushPendingSaves();

				const movedIds = await fileStoreService.batchMoveFiles([
					{
						fileId: sourceId,
						targetPath: targetPath,
					},
				]);

				moduleLog.info('Move completed, new IDs:', movedIds);
				await refreshFileTree();
			} catch (error) {
				moduleLog.error('Error in moveFileOrDirectory:', error);
				if (
					error instanceof Error &&
					error.message !== t('File operation cancelled by user')
				) {
					moduleLog.error('Error moving file or directory:', error);
				}
			}
		},
		[refreshFileTree],
	);

	const renameFile = useCallback(
		async (fileId: string, newFullPath: string) => {
			try {
				const originalFile = await fileStoreService.getFile(fileId);
				if (!originalFile) {
					throw new Error(t('Original file not found'));
				}

				const oldPath = originalFile.path;

				if (oldPath === newFullPath.trim()) {
					return fileId;
				}

				moduleLog.info(
					`Renaming ${originalFile.name} from ${oldPath} to ${newFullPath}`,
				);

				await autoSaveService.flushPendingSaves();

				const movedIds = await fileStoreService.batchMoveFiles(
					[
						{
							fileId,
							targetPath: newFullPath.trim(),
						},
					],

					{ showConflictDialog: true },
				);

				moduleLog.info('Rename completed, new IDs:', movedIds);

				if (movedIds.length === 0) {
					return fileId;
				}

				const newFileId = movedIds[0];

				if (selectedFileId === fileId) {
					setSelectedFileId(newFileId);
				}

				await refreshFileTree();
				return newFileId;
			} catch (error) {
				moduleLog.error('Error in renameFile:', error);
				if (
					error instanceof Error &&
					error.message === t('File operation cancelled by user')
				) {
					throw error;
				}
				moduleLog.error('Error renaming/moving file:', error);
				throw error;
			}
		},
		[refreshFileTree, selectedFileId],
	);

	const updateFileContent = useCallback(
		async (fileId: string, content: string) => {
			try {
				const contentBuffer = stringToArrayBuffer(content);
				await fileStoreService.updateFileContent(fileId, contentBuffer);
			} catch (error) {
				moduleLog.error('Error updating file content:', error);
			}
		},
		[],
	);

	const clearSelectedFile = useCallback(() => {
		setSelectedFileId(null);
	}, []);

	const contextValue = {
		fileTree,
		selectedFileId,
		isLoading,
		selectFile,
		uploadFiles,
		createDirectory,
		deleteFileOrDirectory,
		linkFileToDocument,
		unlinkFileFromDocument,
		getFileContent,
		getFile,
		renameFile,
		updateFileContent,
		refreshFileTree,
		moveFileOrDirectory,
		extractArchiveFile,
		storeZipFile,
		enableFileSystemDragDrop,
		enableInternalDragDrop,
		batchDeleteFiles,
		batchMoveFiles,
		batchUnlinkFiles,
		clearSelectedFile,
	};

	return (
		<FileTreeContext.Provider value={contextValue}>
			{children}
		</FileTreeContext.Provider>
	);
};
