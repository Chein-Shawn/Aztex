// VocalDive Lab additions, AGPL-3.0-or-later.
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { fileStoreService } from '../../services/FileStoreService';
import JSZip from 'jszip';
import {downloadTemplate,waitForLocalStorage,type ReportProgressListener} from './reportProgress';

export const REPORT_STARTER = String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{amsmath,amssymb,graphicx,booktabs}
\title{Physics Laboratory Report}
\author{Group members}
\date{\today}
\begin{document}
\maketitle
\section{Purpose}
Describe the question this experiment investigates.
\section{Theory}
For independent measurements, the standard uncertainty of the mean is
\begin{equation}
u_{\bar{x}}=\frac{s}{\sqrt{n}}.
\end{equation}
\section{Method}
Describe your apparatus, measurements, and controls.
\section{Results}
Include measured values, units, figures, and uncertainties.
\section{Discussion}
Compare the result with the prediction and discuss sources of error.
\section{Conclusion}
State what the evidence supports.
\end{document}
`;

export async function seedReport(docUrl: string,onProgress?:ReportProgressListener,template='superconductor'): Promise<void> {
  if(!['superconductor','article','math-notes','beamer'].includes(template))throw new Error('Unknown report template.');
  const projectId = docUrl.replace(/^yjs:/, '');
  const metadata = new Y.Doc();
  const persistence = new IndexeddbPersistence(`texlyre-project-${projectId}-yjs_metadata`, metadata);
  try {
    await waitForLocalStorage(persistence.whenSynced);
    const data = metadata.getMap('data');
    if ((data.get('documents') as unknown[] | undefined)?.length) return;
    await fileStoreService.initialize(docUrl);
    onProgress?.({stage:'template',loadedBytes:0});
    const archiveBytes=await downloadTemplate(`${__BASE_PATH__}/templates/${template}.zip`,onProgress);
    onProgress?.({stage:'unpack'});
    const archive = await JSZip.loadAsync(archiveBytes);
    const source = await archive.file('main.tex')?.async('string');
    if (!source) throw new Error('Report template is missing main.tex');
    const documentId = crypto.randomUUID();
    const textDoc = new Y.Doc();
    const textPersistence = new IndexeddbPersistence(`texlyre-project-${projectId}-yjs_${documentId}`, textDoc);
    try {
      await waitForLocalStorage(textPersistence.whenSynced);
      if(textDoc.getText('codemirror').length===0)textDoc.getText('codemirror').insert(0, source);
      const manifest = JSON.parse(await archive.file('manifest.json')!.async('string')) as {files:string[]};
      let completed=0;
      for (const name of manifest.files) {
        onProgress?.({stage:'local',file:name,completed,total:manifest.files.length});
        const entry=archive.file(name);
        if (!entry || name.startsWith('/') || name.split('/').includes('..')) throw new Error('Invalid report template entry');
        if(await fileStoreService.getFileByPath(`/${name}`)){onProgress?.({stage:'local',file:name,completed:++completed,total:manifest.files.length});continue;}
        const text=/\.(tex|bib|txt)$/i.test(name);
        const content = text ? await entry.async('string') : await entry.async('arraybuffer');
        if(name.includes('/')) {
          const parent=name.slice(0,name.lastIndexOf('/'));
          if (!(await fileStoreService.getFileByPath(`/${parent}`))) await fileStoreService.storeFile({id:crypto.randomUUID(),name:parent,path:`/${parent}`,type:'directory',lastModified:Date.now()},{showConflictDialog:false});
        }
        await fileStoreService.storeFile({id:crypto.randomUUID(),name:name.split('/').pop()!,path:`/${name}`,type:'file',content,documentId:name==='main.tex'?documentId:undefined,isBinary:!text,lastModified:Date.now()},{showConflictDialog:false});
        onProgress?.({stage:'local',file:name,completed:++completed,total:manifest.files.length});
      }
      metadata.transact(() => {
        data.set('documents', [{id: documentId, name: '/main.tex', content: source, createdAt: Date.now()}]);
        data.set('currentDocId', documentId);
        const project = data.get('projectMetadata') as Record<string,unknown>;
        data.set('projectMetadata',{...project,mainFile:'/main.tex',latexEngine:'busytex-xetex',latexEngineMode:'auto',latexAutoCompileOnSave:true});
      });
    } finally { await textPersistence.destroy(); textDoc.destroy(); }
  } finally { await persistence.destroy(); metadata.destroy(); }
}
