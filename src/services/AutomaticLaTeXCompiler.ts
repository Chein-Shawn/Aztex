import type {LaTeXEngine} from '../types/latex';
import type {CompileResult} from '../types/compilation';
export interface TexSource {path:string;content:string;}
export interface EnginePlan {engines:LaTeXEngine[];reason:'manual'|'directive'|'source'|'default';}
export const engineName=(engine:string)=>({'busytex-pdftex':'pdfLaTeX','busytex-xetex':'XeLaTeX','busytex-luatex':'LuaLaTeX',pdftex:'pdfLaTeX (2020)',xetex:'XeLaTeX (2020)'}[engine]||engine);
export function chooseMainTexFile(files:TexSource[]):string|undefined{
  const tex=files.filter(f=>/\.(tex|ltx|latex)$/i.test(f.path));
  const roots=tex.filter(f=>/\\documentclass(?:\s*\[[^\]]*\])?\s*\{/.test(f.content.replace(/(?<!\\)%.*$/gm,'')));
  return (roots.find(f=>/(^|\/)main\.(tex|ltx|latex)$/i.test(f.path))||roots[0]||tex.find(f=>/(^|\/)main\.tex$/i.test(f.path))||tex[0])?.path;
}
export function planEngines(sources:TexSource[],main:string,preferred:LaTeXEngine,automatic:boolean,previous?:LaTeXEngine):EnginePlan{
  if(!automatic)return {engines:[preferred],reason:'manual'};
  const root=sources.find(f=>f.path.replace(/^\//,'')===main.replace(/^\//,''))?.content||'';
  const directive=root.split('\n').slice(0,30).join('\n').match(/^\s*%\s*!\s*TeX\s+program\s*=\s*([\w-]+)/im)?.[1]?.toLowerCase();
  const named:Record<string,LaTeXEngine>={pdflatex:'busytex-pdftex',pdftex:'busytex-pdftex',xelatex:'busytex-xetex',xetex:'busytex-xetex',lualatex:'busytex-luatex',luatex:'busytex-luatex',luahbtex:'busytex-luatex'};
  if(directive){if(!named[directive])throw new Error(`The document requests the unsupported compiler ${directive}. Choose a supported compiler explicitly.`);return {engines:[named[directive]],reason:'directive'};}
  const source=sources.map(f=>f.content.replace(/(?<!\\)%.*$/gm,'')).join('\n');
  let engines:LaTeXEngine[],reason:EnginePlan['reason']='source';
  if(/\\(?:directlua|latelua)\b|\{(?:luacode|luatexja|luatexja-fontspec)\}/i.test(source))engines=['busytex-luatex'];
  else if(/xeCJK|\\XeTeX\w*|\{xltxtra\}/i.test(source))engines=['busytex-xetex'];
  else if(/fontspec|unicode-math|ctex|[\u2e80-\u9fff]/i.test(source))engines=['busytex-xetex','busytex-luatex'];
  else {engines=['busytex-pdftex','busytex-xetex','busytex-luatex'];reason='default';}
  if(previous&&engines.includes(previous))engines=[previous,...engines.filter(e=>e!==previous)];
  return {engines,reason};
}
// These are the complaints another engine can really answer.
const wrongEngine=(log:string)=>/requires? (?:either |the )?(?:Xe|Lua|pdf)(?:La)?TeX|cannot-use-pdftex|(?:run|compiled?|used?|works?) (?:only )?(?:with|under) (?:either )?(?:Xe|Lua|pdf)(?:La)?TeX|Unicode character|not set up for use with LaTeX|Undefined control sequence[^\n]*\n[^\n]*\\(?:XeTeX|directlua|pdf[a-z]+|setmainfont)/i.test(log);
export const isSourceError=(log:string)=>/Undefined control sequence|Missing \$ inserted|Runaway argument|File ended while scanning|Extra }, or forgotten|Emergency stop.*missing|I can't find file|LaTeX Error: File [`'][^\n]+not found/i.test(log);
export async function executeEnginePlan(plan:EnginePlan,compile:(engine:LaTeXEngine)=>Promise<CompileResult>,options:{cancelled?:()=>boolean;onAttempt?:(engine:LaTeXEngine,index:number,total:number)=>void}={}):Promise<CompileResult>{
  const attempts:{engine:string;status:number;durationMs:number}[]=[];
  let result:CompileResult={status:-1,log:'No compiler was attempted.'},usable:CompileResult|undefined;
  for(const engine of plan.engines){
    if(options.cancelled?.())return {status:-1,log:'Compilation stopped by user.',attempts};
    options.onAttempt?.(engine,attempts.length+1,plan.engines.length);const started=Date.now();
    try{result=await compile(engine);}catch(error){result={status:-1,log:error instanceof Error?error.message:String(error)};}
    if(result.status===0&&!result.pdf?.length)result={...result,status:-1,log:`Compiler returned no PDF.\n${result.log}`};
    if(options.cancelled?.())return {status:-1,log:'Compilation stopped by user.',attempts};
    attempts.push({engine,status:result.status,durationMs:Date.now()-started});
    result={...result,engine,attempts:[...attempts]};
    if(result.status===0&&result.pdf?.length){
      if(!/^! /m.test(result.log)||!wrongEngine(result.log))break;
      // A PDF with letters missing: keep it, but see whether another engine does better.
      usable??=result;continue;
    }
    // Changing engines cannot repair a mistake in the text; it only delays the
    // explanation. Try the next one when TeX asks for it, or stopped without a reason.
    if(!wrongEngine(result.log)&&(isSourceError(result.log)||/^(?:! |[^\n:]{1,200}\.\w+:\d+: )/m.test(result.log)))break;
  }
  if(usable&&(result.status!==0||!result.pdf?.length||/^! /m.test(result.log)))result={...usable,attempts:[...attempts]};
  const summary=attempts.map(a=>`${engineName(a.engine)}: ${a.status===0?'OK':`failed (${a.status})`}`).join(' → ');
  return {...result,log:`[Aztex ${plan.reason==='manual'?'compiler':'automatic compiler'}: ${summary}]\n${result.log}`};
}
