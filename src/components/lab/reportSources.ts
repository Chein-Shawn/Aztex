// The text of the open report as it is now, unsaved collaborative edits included.
import {fileStoreService} from '../../services/FileStoreService';
import {readWorkspaceText} from './localWorkspace';
import {cloudProject} from './cloudRuntime';
import {cloudText} from './cloudProjects';
import {SOURCE_PATTERN,type ReportFile} from './reportContext';
import type {SourceFile} from './aiEditContract';

const clean=(path:string)=>path.replace(/^\.?\/+/,'');
export const readSource=(id:string,path:string)=>cloudProject(id)?cloudText(path,id):readWorkspaceText(id,path);
export async function readReportSources(id:string):Promise<{sources:SourceFile[];inventory:ReportFile[]}> {
  const files=(await fileStoreService.getAllFiles(false,false,false)).filter(file=>file.type==='file'&&!/(^|\/)\./.test(file.path)&&!/(^|\/)AGENTS\.md$/i.test(file.path));
  const sources:SourceFile[]=[];
  for(const file of files.filter(file=>SOURCE_PATTERN.test(file.path)))sources.push({path:clean(file.path),content:await readSource(id,file.path)});
  // Every file is listed, so a missing figure can be told from a misspelled one.
  return {sources,inventory:files.map(file=>({path:file.path,size:(file as {size?:number}).size}))};
}
