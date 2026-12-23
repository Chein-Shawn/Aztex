// One request shape for every cloud service that reads the shared edit format.
import i18next from 'i18next';
import {EDIT_CONTRACT} from './aiEditContract';
import {describePack,PARTIAL_NOTE,type Pack} from './contextPack';

export interface RepairFocus {path:string;line:number;endLine:number;}
export function repairPrompt({pack,log,request,context,withPdf=false}:{pack:Pack;log:string;request?:string;context?:string;withPdf?:boolean}):string {
  return [
    EDIT_CONTRACT,
    ...(/^zh/i.test(i18next.language||'')?['- Write the explanation and the NOTES in Traditional Chinese (Taiwan), in plain words. Keep the markers as they are.']:[]),'',
    ...(context?[context,'']:[]),
    ...(withPdf?['The attached PDF is what this source currently produces. Use it to see the layout; the edits still go in the source.','']:[]),
    ...(pack.partial?[PARTIAL_NOTE,'']:[]),
    request?.trim()?`Request: ${request.trim()}`:'Fix the LaTeX compilation errors below.','',
    'Compiler log (end):',log.slice(-6000),'',
    'Report source:',describePack(pack),
  ].join('\n');
}
