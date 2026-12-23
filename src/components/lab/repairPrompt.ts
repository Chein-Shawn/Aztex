// One request shape for every cloud service that reads the shared edit format.
import i18next from 'i18next';
import {EDIT_CONTRACT} from './aiEditContract';
import type {SourceFile} from './aiEditContract';
import {describePack,PARTIAL_NOTE,type Pack} from './contextPack';

export interface RepairFocus {path:string;line:number;endLine:number;}
/** What every service is given. `report` is the list of problems Aztex worked out. */
export interface RepairJob {files:SourceFile[];log:string;request?:string;context?:string;report?:string;places?:{path:string;line:number;endLine?:number}[];focus?:RepairFocus;signal?:AbortSignal;/** Milliseconds to wait at most. */giveUp?:number;}
export function repairPrompt({pack,log,request,context,report,withPdf=false}:{pack:Pack;log:string;request?:string;context?:string;report?:string;withPdf?:boolean}):string {
  return [
    EDIT_CONTRACT,
    ...(/^zh/i.test(i18next.language||'')?['- Write the explanation, every WHY and the NOTES in Traditional Chinese (Taiwan), in plain words. Keep the markers as they are.']:[]),'',
    ...(context?[context,'']:[]),
    ...(withPdf?['The attached PDF is what this source currently produces. Use it to see the layout; the edits still go in the source.','']:[]),
    ...(pack.partial?[PARTIAL_NOTE,'']:[]),
    request?.trim()&&!report?`Request: ${request.trim()}`:report?'Solve every problem listed below, errors and warnings. For a problem that needs no change, or that an edit cannot solve, say so in a NOTES block with its number. Leave none unmentioned.':'Fix the LaTeX compilation errors below.','',
    ...(report&&request?.trim()?[`The author adds: ${request.trim()}`,'']:[]),
    ...(report?[report,'']:[]),
    'Compiler log (end):',log.slice(-6000),'',
    'Report source:',describePack(pack),
  ].join('\n');
}
