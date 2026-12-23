import {parseLatexLog} from '../plugins/loggers/latex_visualizer/parser';
// TeX goes on after most mistakes, so a finished PDF can still have errors.
export function countTexErrors(log:string):number{
  if(!/^! /m.test(log))return 0;
  return Math.max(1,parseLatexLog(log).filter(entry=>entry.type==='error').length);
}
