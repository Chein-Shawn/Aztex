import {existsSync,statSync} from 'node:fs';
import {act,fireEvent,render,screen} from '@testing-library/react';
import DemoClip,{CLIPS,clipText} from '../../src/components/lab/DemoClip';
import AboutAztex from '../../src/components/lab/AboutAztex';
import FirstPdf from '../../src/components/output/FirstPdf';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key,i18n:{language:'zh-Hant'}})}));
jest.mock('@/i18n',()=>({t:(key:string,values?:Record<string,unknown>)=>key.replace(/\{\{(\w+)\}\}/g,(_,name)=>String(values?.[name]))}));
const film=()=>document.querySelector('video')!;
let play:jest.SpyInstance;
const motion=(reduce:boolean)=>{window.matchMedia=jest.fn().mockReturnValue({matches:reduce,addEventListener:jest.fn(),removeEventListener:jest.fn()}) as never;};
beforeEach(()=>{motion(false);play=jest.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();jest.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});});
afterEach(()=>jest.restoreAllMocks());
test('clips play in turn and can be paused',()=>{
  render(<DemoClip/>);expect(play).toHaveBeenCalled();expect(film().src).toMatch(/demo\/live-zh\.mp4$/);
  fireEvent.ended(film());expect(film().src).toMatch(/demo\/repair-zh\.mp4$/);
  fireEvent.click(screen.getByRole('button',{name:'Pause the clip'}));expect(screen.getByRole('button',{name:'Play the clip'})).toBeInTheDocument();
});
test('less motion leaves the still picture until the reader presses play',()=>{
  motion(true);render(<DemoClip/>);expect(play).not.toHaveBeenCalled();expect(film().poster).toMatch(/live-zh\.webp$/);
  fireEvent.click(screen.getByRole('button',{name:'Play the clip'}));expect(play).toHaveBeenCalled();
});
test('a clip that cannot load leaves no hole',()=>{render(<DemoClip/>);fireEvent.error(film());expect(document.querySelector('figure')).toBeNull();});
test.each(CLIPS.flatMap(clip=>['zh','en'].map(lang=>[clip,lang])))('%s-%s is there and small enough',(clip,lang)=>{
  expect(existsSync(`public/demo/${clip}-${lang}.webp`)).toBe(true);expect(statSync(`public/demo/${clip}-${lang}.mp4`).size).toBeLessThan(1.5*1048576);
});
test('choosing a feature on the About page shows its clip',()=>{
  render(<AboutAztex/>);fireEvent.click(screen.getByRole('button',{name:'About Aztex'}));
  fireEvent.click(screen.getByRole('button',{name:new RegExp(clipText.draw.title)}));expect(film().src).toMatch(/draw-zh\.mp4$/);expect(film().loop).toBe(true);
  // Every answer is readable without seeing colours.
  for(const cell of document.querySelectorAll('.az-compare td'))expect(cell.querySelector('svg')).toHaveAccessibleName(/Yes|Partly|No/);
});
test('the first compile shows how much is downloaded',()=>{
  render(<FirstPdf/>);act(()=>{document.dispatchEvent(new CustomEvent('busytex-download-progress',{detail:{percent:41.6}}));});
  expect(screen.getByText('Downloading LaTeX files: 42%')).toBeInTheDocument();
});
