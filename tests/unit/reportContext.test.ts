import {describeEngine,describeFiles,describeReportContext,SOURCE_PATTERN,describeFileKind} from '@/components/lab/reportContext';

jest.mock('@/i18n',()=>({t:(key:string)=>key}));

describe('what the model is told about the report besides the source',()=>{
  test('the engine, what else was tried, and whether anything came out',()=>{
    const text=describeEngine({status:1,log:'',logType:'latex',startedAt:0,finishedAt:1,
      engine:'xelatex',attempts:[{engine:'pdflatex',status:1,durationMs:10},{engine:'xelatex',status:1,durationMs:20}],
      pdf:new Uint8Array(4096)});
    expect(text).toContain('Compiler: xelatex');
    expect(text).toContain('pdflatex (exit 1)');
    expect(text).toContain('Exit status: 1');
    expect(text).toMatch(/partial PDF of 4 KB/);
  });

  test('a failed compile with no output says so, instead of staying silent',()=>{
    expect(describeEngine({status:1,log:'',logType:'latex',startedAt:0,finishedAt:1}))
      .toContain('No PDF was produced');
  });

  test('a single engine attempt is not listed as a fallback chain',()=>{
    const text=describeEngine({status:0,log:'',logType:'latex',startedAt:0,finishedAt:1,
      engine:'pdflatex',attempts:[{engine:'pdflatex',status:0,durationMs:9}]});
    expect(text).not.toContain('Engines tried');
  });

  test('files that are not sent are still listed, by name and kind',()=>{
    const text=describeFiles(
      [{path:'/main.tex',size:2048},{path:'/figures/plot.png',size:51200},{path:'/refs.bib',size:900}],
      ['main.tex','refs.bib']);
    expect(text).toContain('main.tex (2 KB) — source below');
    expect(text).toContain('refs.bib (900 B) — source below');
    // The image is the point: its bytes are absent but its name is not.
    expect(text).toContain('figures/plot.png (50 KB) — image');
  });

  test('every kind of auxiliary file is named rather than called a file',()=>{
    expect(describeFileKind('a/b.png')).toBe('image');
    expect(describeFileKind('x.eps')).toBe('figure or included document');
    expect(describeFileKind('x.bst')).toBe('bibliography style');
    expect(describeFileKind('x.sty')).toBe('local package or class');
    expect(describeFileKind('x.ttf')).toBe('font file');
    expect(describeFileKind('x.drawio')).toBe('drawing');
  });

  test('the source pattern covers the files a compile actually reads',()=>{
    for(const path of ['main.tex','refs.bib','ieee.bst','local.sty','a.cls','biblatex.bbx','fig.tikz','notes.md','data.csv','doc.typ'])
      expect(SOURCE_PATTERN.test(path)).toBe(true);
    for(const path of ['plot.png','scan.pdf','font.ttf','archive.zip'])
      expect(SOURCE_PATTERN.test(path)).toBe(false);
  });

  test('with nothing to report the block is empty rather than a bare heading',()=>{
    expect(describeReportContext(null,[],[])).toBe('');
  });
});
