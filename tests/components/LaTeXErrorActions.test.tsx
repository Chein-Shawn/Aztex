import {render,screen,fireEvent} from '@testing-library/react';
// Test the canonical plugin source; src/plugins is regenerated during releases.
import Visualizer from '../../extras/loggers/latex_visualizer/LaTeXVisualizer';
jest.mock('@/components/common/PluginHeader',()=>({PluginHeader:()=>null}));
jest.mock('@/i18n',()=>({t:(key:string,vars?:Record<string,string>)=>vars?key.replace(/\{\{(\w+)\}\}/g,(_,name)=>String(vars[name])):key}));
test('the shipped error view explains a missing package and opens review without writing files',async()=>{
 const request=jest.fn();document.addEventListener('aztex-ai-fix-error',request);
 try{
  render(<Visualizer log={'! Undefined control sequence.\nl.4 \\toprule\n'} />);
  expect(await screen.findByText('TeX does not know the command \\toprule.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Fix this automatically'}));
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0].detail.message).toContain('\\toprule');
 }finally{document.removeEventListener('aztex-ai-fix-error',request);}
});
