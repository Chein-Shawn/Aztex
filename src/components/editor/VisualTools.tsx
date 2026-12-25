import {t} from '@/i18n';
import WorkspaceMenu from '../common/WorkspaceMenu';
import {visualInsertion} from './visualInsertion';
import {ySyncFacet,yUndoManagerKeymap} from 'y-codemirror.next';
import DiagramEditor from './DiagramEditor';
import {useState,type RefObject} from 'react';
import type {EditorView} from '@codemirror/view';
import {undo,redo} from '@codemirror/commands';
import {visualModeEffect,visualRanges} from './latexVisual';
export default function VisualTools({viewRef,disabled,projectId}:{viewRef:RefObject<EditorView|null>;disabled?:boolean;projectId:string}){
  const [diagram,setDiagram]=useState(false);
  const [visual,setVisual]=useState(()=>localStorage.getItem('aztex-editor-mode')!=='source');
  const insert=(before:string,after='',placeholder=t("Text"))=>{const view=viewRef.current;if(!view||disabled)return;const {from,to}=view.state.selection.main;view.dispatch({...visualInsertion(view.state.doc.toString(),from,to,before,after,placeholder,visual),userEvent:'input'});view.focus();};
  // A diagram saved again keeps its place; an older PNG of it gives way to the PDF.
  function placeDiagram(path:string){
    const view=viewRef.current,stem=path.replace(/\.\w+$/,'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const found=view&&!disabled?[...view.state.doc.toString().matchAll(new RegExp(`\\{${stem}\\.(?:png|pdf)\\}`,'g'))]:[];
    if(view&&found.length)view.dispatch({changes:found.map(match=>({from:match.index,to:match.index+match[0].length,insert:`{${path}}`})),userEvent:'input'});
    else insert('\n\\includegraphics[width=0.8\\linewidth]{'+path+'}\n','','');
  }
  function mode(){const next=!visual;setVisual(next);localStorage.setItem('aztex-editor-mode',next?'visual':'source');const view=viewRef.current;if(view){const preamble=next?visualRanges(view.state.doc.toString()).find(r=>r.kind==='preamble'):undefined;view.dispatch({effects:visualModeEffect.of(next),...(preamble&&view.state.selection.main.head<=preamble.to?{selection:{anchor:Math.min(view.state.doc.length,preamble.to+1)},scrollIntoView:true}:{})});}}
  return <><div className='az-visual-tools' role='toolbar' aria-label={t("LaTeX editing tools")}>
    <button type='button' onClick={mode} aria-pressed={visual}>{visual?t("Visual"):t("Source")} ▾</button>
    <button type='button' title={t("Bold")} disabled={disabled} onClick={()=>insert('\\textbf{','}')}>B</button>
    <button type='button' title={t("Italic")} disabled={disabled} onClick={()=>insert('\\emph{','}')}>I</button>
    <select aria-label={t("Insert heading")} value='' disabled={disabled} onChange={e=>insert(`\n\\${e.target.value}{`,'}\n',t("Heading"))}><option value='' disabled>{t("Section")}</option><option value='section'>{t("Section")}</option><option value='subsection'>{t("Subsection")}</option><option value='subsubsection'>{t("Subsubsection")}</option></select>
    <button type='button' disabled={disabled} onClick={()=>insert('\n\\[\n','\n\\]\n','E = mc^2')}>{t("Equation")}</button>
    <WorkspaceMenu label={t('Insert')}><div className='az-insert-options'>
    <button type='button' disabled={disabled} onClick={()=>insert('\n\\begin{itemize}\n\\item ','\n\\end{itemize}\n',t("Item"))}>{t("List")}</button>
    <button type='button' disabled={disabled} onClick={()=>insert('\n\\begin{enumerate}\n\\item ','\n\\end{enumerate}\n',t("Item"))}>{t("Numbered list")}</button>
    <button type='button' disabled={disabled} onClick={()=>insert('\n\\begin{tabular}{ll}\n','\n\\end{tabular}\n','Column & Value \\\\\nData & 1 \\\\')}>{t("Table")}</button>
    <button type='button' disabled={disabled} onClick={()=>insert('\n\\begin{figure}[htbp]\n\\centering\n\\includegraphics[width=0.8\\linewidth]{','}\n\\caption{Caption}\n\\end{figure}\n','figure.png')}>{t("Image")}</button>
    <button type='button' disabled={disabled} onClick={()=>insert('\\cite{','}','reference-key')}>{t("Citation")}</button>
    <button type='button' disabled={disabled} onClick={()=>setDiagram(true)}>{t('Diagram')}</button>
    </div></WorkspaceMenu>
    <button type='button' title={t('Undo')} aria-label={t('Undo')} disabled={disabled} onClick={()=>{const view=viewRef.current;if(view){if(view.state.facet(ySyncFacet))yUndoManagerKeymap[0].run?.(view);else undo(view);}}}>↶</button><button type='button' title={t('Redo')} aria-label={t('Redo')} disabled={disabled} onClick={()=>{const view=viewRef.current;if(view){if(view.state.facet(ySyncFacet))yUndoManagerKeymap[1].run?.(view);else redo(view);}}}>↷</button>
<span>{t("Partial preview · Full layout in PDF")}</span>
  </div>{diagram&&<DiagramEditor projectId={projectId} onClose={()=>setDiagram(false)} onInsert={placeDiagram}/>}</>;
}
