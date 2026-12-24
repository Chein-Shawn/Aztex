import {readFileSync} from 'node:fs';
import i18next from '../../src/i18n';
const read=(name:string)=>JSON.parse(readFileSync(`translations/locales/${name}.json`,'utf8')) as Record<string,string>;
const added=read('lab-zh-Hant'),slots=(text:string)=>[...new Set(text.match(/\{\{\s*\w+/g)??[])].sort();
test('Simplified Chinese is Simplified, also for the text Aztex added',async()=>{
  const words=(language:string)=>i18next.getFixedT(language)('Open private repository');
  expect(words('zh-Hant')).toBe('開啟私人儲存庫');expect(words('zh')).toBe('开启私人仓库');expect(words('en')).toBe('Open private repository');
  const simplified=read('lab-zh-Hans');expect(Object.keys(added).filter(key=>!simplified[key]&&!read('zh-CN')[key])).toEqual([]);
});
test('names and numbers put into a sentence are kept in every translation',()=>{
  for(const file of ['lab-zh-Hant','lab-zh-Hans']){const texts=read(file);expect(Object.keys(texts).filter(key=>added[key]&&slots(key).some(slot=>!slots(texts[key]).includes(slot)))).toEqual([]);}
});
test('the language list counts the text Aztex added and calls nothing experimental',()=>{
  const {languages}=JSON.parse(readFileSync('translations/locales.config.json','utf8'));
  expect(languages.find((item:any)=>item.code==='zh-Hant').coverage).toBe(100);expect(JSON.stringify(languages)).not.toMatch(/實驗|实验/);
});
