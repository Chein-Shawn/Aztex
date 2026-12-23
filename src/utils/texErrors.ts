import {diagnose,tally} from '../components/lab/reportDoctor';
// TeX goes on after most mistakes, so a finished PDF can still have errors, or
// print [?] where a citation should be. Counts the same things the list shows.
export function countTexErrors(log:string,files:{path:string;content:string}[]=[]):number{
  if(!files.length&&!/^! |undefined on|Missing character|couldn't open|find a database entry/m.test(log))return 0;
  return tally(diagnose(log,files)).errors||(/^! /m.test(log)?1:0);
}
