import {chooseMainTexFile,planEngines,executeEnginePlan} from '../../src/services/AutomaticLaTeXCompiler';
const source=(content:string)=>[{path:'/main.tex',content}];
const ok={status:0,pdf:new Uint8Array([37,80,68,70]),log:'PDF written'};
test('recognizes Unicode, Xe-only packages, Lua-only commands and a root document',()=>{
  expect(planEngines(source('\\usepackage{fontspec} 中文'),'/main.tex','pdftex',true).engines).toEqual(['busytex-xetex','busytex-luatex']);
  expect(planEngines(source('\\usepackage{xeCJK}'),'/main.tex','pdftex',true).engines).toEqual(['busytex-xetex']);
  expect(planEngines(source('\\directlua{print(1)}'),'/main.tex','pdftex',true).engines).toEqual(['busytex-luatex']);
  expect(chooseMainTexFile([{path:'chapter.tex',content:'\\section{Text}'},{path:'report.tex',content:'\\documentclass{article}'}])).toBe('report.tex');
});
test('explicit manual choice and TeX program directives disable automatic switching',()=>{
  expect(planEngines(source('% !TeX program = xelatex'),'/main.tex','busytex-pdftex',false)).toMatchObject({engines:['busytex-pdftex'],reason:'manual'});
  expect(planEngines(source('% !TeX program = lualatex'),'/main.tex','pdftex',true)).toMatchObject({engines:['busytex-luatex'],reason:'directive'});
  expect(()=>planEngines(source('% !TeX program = unknown'),'/main.tex','pdftex',true)).toThrow(/unsupported/);
});
test('retries each compatible engine at most once and retains attempt evidence',async()=>{
  const compile=jest.fn().mockRejectedValueOnce(new Error('Engine failed to initialize')).mockResolvedValue(ok);
  const result=await executeEnginePlan(planEngines(source('Hello'),'/main.tex','pdftex',true),compile);
  expect(compile.mock.calls.map(([engine])=>engine)).toEqual(['busytex-pdftex','busytex-xetex']);
  expect(result).toMatchObject({status:0,engine:'busytex-xetex',attempts:[{status:-1},{status:0}]});
});
test('source syntax errors stop retrying and remain available for AI repair',async()=>{
  const compile=jest.fn().mockResolvedValue({status:1,log:'! Undefined control sequence. \\missingcommand'});
  const result=await executeEnginePlan(planEngines(source('Hello'),'/main.tex','pdftex',true),compile);
  expect(compile).toHaveBeenCalledTimes(1);expect(result.status).toBe(1);expect(result.log).toContain('Undefined control sequence');
});
test('stop cancels fallback and a missing PDF is not reported as success',async()=>{
  let stopped=false;const compile=jest.fn(async()=>{stopped=true;return {status:1,log:'driver failed'};});
  expect((await executeEnginePlan(planEngines(source('Hi'),'/main.tex','pdftex',true),compile,{cancelled:()=>stopped})).status).toBe(-1);
  expect(compile).toHaveBeenCalledTimes(1);
  const noPdf=jest.fn().mockResolvedValue({status:0,log:'empty output'});expect((await executeEnginePlan({engines:['busytex-pdftex'],reason:'manual'},noPdf)).status).toBe(-1);
});
test('reuses a successful compatible engine without overriding new document requirements',()=>{
  expect(planEngines(source('Hello'),'/main.tex','pdftex',true,'busytex-xetex').engines[0]).toBe('busytex-xetex');
  expect(planEngines(source('\\directlua{print(1)}'),'/main.tex','pdftex',true,'busytex-xetex').engines).toEqual(['busytex-luatex']);
});

test('a mistake in the text is reported at once instead of being tried on every engine',async()=>{
  const plan={engines:['busytex-xetex','busytex-luatex'],reason:'source'} as const;
  for(const log of ['! LaTeX Error: Missing \\begin{document}.','./main.tex:12: Too many }\'s.','! Missing number, treated as zero.']){
    const compile=jest.fn().mockResolvedValue({status:1,log});await executeEnginePlan({...plan,engines:[...plan.engines]},compile);expect(compile).toHaveBeenCalledTimes(1);
  }
});
test('another engine is tried when TeX asks for one or stops without a reason',async()=>{
  for(const log of ['! Fatal Package fontspec Error: The fontspec package requires either XeTeX or LuaTeX.','! LaTeX Error: Unicode character 高 (U+9AD8)','engine stopped']){
    const compile=jest.fn().mockResolvedValue({status:1,log});await executeEnginePlan({engines:['busytex-pdftex','busytex-xetex'],reason:'default'},compile);expect(compile).toHaveBeenCalledTimes(2);
  }
});
test('a PDF finished past mistakes is kept, unless another engine really answers the complaint',async()=>{
  const pdf=new Uint8Array([1]),slip={status:0,pdf,log:'! Undefined control sequence.\nl.3 \\fra'},letters={status:0,pdf,log:'! LaTeX Error: Unicode character 高 (U+9AD8)'};
  const plan=()=>({engines:['busytex-pdftex','busytex-xetex'],reason:'default'} as any);
  const once=jest.fn().mockResolvedValue(slip);expect((await executeEnginePlan(plan(),once)).status).toBe(0);expect(once).toHaveBeenCalledTimes(1);
  const better=jest.fn().mockResolvedValueOnce(letters).mockResolvedValue(ok);expect(await executeEnginePlan(plan(),better)).toMatchObject({status:0,engine:'busytex-xetex'});
  const worse=jest.fn().mockResolvedValueOnce(letters).mockResolvedValue({status:1,log:'engine stopped'});expect(await executeEnginePlan(plan(),worse)).toMatchObject({status:0,engine:'busytex-pdftex',attempts:[{status:0},{status:1}]});
});
