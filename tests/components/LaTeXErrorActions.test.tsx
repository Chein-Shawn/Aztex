import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
// Test the canonical plugin source; src/plugins is regenerated during releases.
import Visualizer from '../../extras/loggers/latex_visualizer/LaTeXVisualizer';
import {goToSource} from '../../src/components/lab/goToSource';
jest.mock('@/components/common/PluginHeader',()=>({PluginHeader:()=>null}));
const fill=(key:string,vars?:Record<string,unknown>)=>key.replace(/\{\{?(\w+)\}?\}/g,(whole,name)=>vars&&name in vars?String(vars[name]):whole);
jest.mock('@/i18n',()=>({t:(key:string,vars?:Record<string,unknown>)=>fill(key,vars)}));
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,vars?:Record<string,unknown>)=>fill(key,vars)})}));
jest.mock('@/components/lab/goToSource',()=>({goToSource:jest.fn(async()=>true)}));
jest.mock('@/services/FileStoreService',()=>({fileStoreService:{getCurrentProjectId:()=>'r'}}));
jest.mock('@/hooks/useFileTree',()=>({useFileTree:()=>({uploadFiles:jest.fn(),createDirectory:jest.fn()})}));
jest.mock('@/components/lab/reportSources',()=>({readReportSources:jest.fn(async()=>({inventory:[],sources:[{path:'main.tex',content:'\\documentclass{article}\n\\begin{document}\nSee \\cite{key}.\n\\toprule\n\\includegraphics{plot.png}\nAgain \\cite{key}.\n\\end{document}'},{path:'refs.bib',content:''}]}))}));
const log="! Undefined control sequence.\nl.4 \\toprule\n\n! Package pdftex.def Error: File `plot.png' not found: using draft setting.\n\nl.5 \\includegraphics{plot.png}\n\nLaTeX Warning: Citation `key' on page 1 undefined on input line 3.\n\nOverfull \\hbox (28.45pt too wide) in paragraph at lines 3--3\n";
const row=(text:RegExp)=>screen.getByText(text).closest('li')!;

test('every error and warning jumps to its place, and every place of a citation is listed',async()=>{
  render(<Visualizer log={log}/>);await screen.findByText(/^main\.tex · Line 6$/);
  fireEvent.click(row(/does not know the command \\toprule/));await waitFor(()=>expect(goToSource).toHaveBeenLastCalledWith(expect.objectContaining({path:'main.tex',line:4})));
  fireEvent.click(within(row(/key is cited/)).getByText(/Line 6/));expect(goToSource).toHaveBeenLastCalledWith({path:'main.tex',line:6});
  fireEvent.click(row(/runs 10\.0 mm past/));await waitFor(()=>expect(goToSource).toHaveBeenLastCalledWith(expect.objectContaining({line:3})));
});
test('one press sends the whole list; each entry, warnings included, can be sent alone',async()=>{
  const request=jest.fn();document.addEventListener('aztex-ai-fix-error',request);
  try{
    render(<Visualizer log={log}/>);await screen.findByText(/^main\.tex · Line 6$/);
    fireEvent.click(screen.getByRole('button',{name:'Fix all problems'}));expect(request.mock.calls[0][0].detail).toEqual({keys:undefined,log});
    fireEvent.click(within(row(/runs 10\.0 mm past/)).getByRole('button',{name:'Fix with AI'}));expect(request.mock.calls[1][0].detail.keys[0]).toMatch(/^box/);
  }finally{document.removeEventListener('aztex-ai-fix-error',request);}
});
test('a missing picture offers the upload next to the message',async()=>{
  render(<Visualizer log={log}/>);await act(async()=>{});
  expect(within(row(/The image plot\.png is not in this report/)).getByRole('button',{name:'Upload the image'})).toBeEnabled();
});
test('the filter shows only errors or only warnings',async()=>{
  render(<Visualizer log={log}/>);await act(async()=>{});
  fireEvent.click(screen.getByRole('button',{name:'1 warnings'}));expect(screen.getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:'1 warnings'}));expect(screen.getAllByRole('listitem')).toHaveLength(4);
});
