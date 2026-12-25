import fs from 'fs';
import path from 'path';
import {THEMES,applyTheme,chooseTheme,knownTheme,shownTheme,themeChoice} from '../../src/services/themeChoice';

const css=fs.readFileSync('src/styles/themes.css','utf8');
const palette=(id:string):Record<string,string>=>{
  const block=css.slice(css.indexOf(`[data-theme-variant="${id}"]`)).match(/\{([^}]*)\}/)![1];
  return Object.fromEntries([...block.matchAll(/--az-([\w-]+):\s*(#\w+);/g)].map(match=>[match[1],match[2]]));
};
const light=(hex:string)=>{const [r,g,b]=[1,3,5].map(at=>parseInt(hex.slice(at,at+2),16)/255).map(value=>value<=.03928?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
const contrast=(a:string,b:string)=>{const [high,low]=[light(a),light(b)].sort((x,y)=>y-x);return(high+.05)/(low+.05);};
const themes=THEMES.filter(theme=>theme.id!=='system').map(theme=>theme.id);

// What is written on what, anywhere in Aztex.
const TEXT:[string,string[]][]=[
  ['ink',['bg','surface','surface-2','hover','accent-soft','good-soft','warn-soft','bad-soft','info-soft','good-mark','bad-mark','flash']],
  ['muted',['bg','surface','surface-2','hover']],
  ['accent',['bg','surface','surface-2','accent-soft']],
  ['on-accent',['accent','accent-hover']],
  ['hero-ink',['hero','hero-deep']],['hero-muted',['hero','hero-deep']],
  ['on-cta',['cta','cta-hover']],
  ['good',['surface','good-soft']],['warn',['surface','warn-soft','bg']],['bad',['surface','bad-soft','surface-2']],['info',['surface','info-soft']],
  ['surface',['bad']],
];
describe.each(themes)('%s',id=>{
  const colors=palette(id);
  test('has every colour',()=>expect(Object.keys(colors)).toEqual(Object.keys(palette('light'))));
  test.each(TEXT.flatMap(([ink,grounds])=>grounds.map(ground=>[ink,ground])))('%s is readable on %s',(ink,ground)=>{
    expect(contrast(colors[ink],colors[ground])).toBeGreaterThanOrEqual(4.5);
  });
  // The cursor is a thin line: it must show on every ground a line of source can have.
  test.each(['surface','surface-2','hover','accent-soft','good-soft','bad-soft','good-mark','bad-mark','flash'])('the text cursor can be seen on %s',ground=>{
    expect(contrast(colors.caret,colors[ground])).toBeGreaterThanOrEqual(3);
  });
  test('outlines of controls can be seen',()=>expect(contrast(colors['line-strong'],colors.surface)).toBeGreaterThanOrEqual(3));
  test('code is readable',()=>{
    const mode=THEMES.find(theme=>theme.id===id)!.isDark?'dark':'light',block=css.slice(css.indexOf('/* Code and storage')).split(`[data-theme-mode="${mode}"]`)[1].split('}')[0];
    for(const [,name,hex] of block.matchAll(/--cm-color-([\w-]+):\s*(#\w+)/g))expect([name,contrast(hex,colors.surface)>=4.5]).toEqual([name,true]);
  });
});

test('style sheets take their colours from the themes',()=>{
  const sheets=['vocaldive-lab','aztex-workspace','home','share','gemini-setup','components/toast','components/chat','components/editor-tabs','components/file-explorer','shared/buttons','shared/forms','shared/modals'];
  for(const name of sheets) {
    const text=fs.readFileSync(path.join('src/styles',`${name}.css`),'utf8').replace(/\/\*[^]*?\*\//g,'').replace(/url\([^)]*\)/g,'');
    // White paper, the colour picker and see-through tints over the green header are the exceptions.
    expect([name,(text.match(/#[0-9a-fA-F]{6}\b/g)||[]).filter(color=>!/^#(ffffff|000000)$/i.test(color))]).toEqual([name,[]]);
  }
});
test('a retired theme leads to the nearest one, and the choice is kept',()=>{
  expect(knownTheme('nord')).toBe('dark');expect(knownTheme('solarized_light')).toBe('paper');expect(knownTheme('tritanopia')).toBe('color_safe');expect(knownTheme('nonsense')).toBeUndefined();
  expect(themeChoice()).toBe('light');chooseTheme('atom_light');expect(themeChoice()).toBe('light');
  chooseTheme('high_contrast');expect(localStorage.getItem('aztex-theme')).toBe('high_contrast');expect(shownTheme()).toBe('high_contrast');
  applyTheme();expect(document.documentElement.dataset).toMatchObject({theme:'dark',themeMode:'dark',themeVariant:'high_contrast'});
});
