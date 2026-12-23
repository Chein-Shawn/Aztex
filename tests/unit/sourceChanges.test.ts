import {addChange,applyChanges,changedText,linesLost,toEdits,viewChange,type Change} from '../../src/components/lab/sourceChanges';
const text='one\ntwo\nthree\nfour\nfive\n',base=new Map([['a.tex',text],['b.tex','x\ny']]);
const swap=(changes:Change[],find:string,put:string,why='',path='a.tex')=>{const now=changedText(base,changes,path),start=now.indexOf(find);return addChange(base,changes,{path,start,end:start+find.length,text:put,why});};
test('separate places stay separate, whatever order they arrive in',()=>{
  let list=swap([],'four','4','b');list=swap(list,'one','1','a');list=swap(list,'x','z','c','b.tex');
  expect(list.filter(change=>change.path==='a.tex').map(change=>change.why)).toEqual(['a','b']);
  expect(changedText(base,list,'a.tex')).toBe('1\ntwo\nthree\n4\nfive\n');
  expect(changedText(base,list.filter(change=>change.why!=='a'),'a.tex')).toBe('one\ntwo\nthree\n4\nfive\n');
  expect(toEdits(base,list).map(edit=>edit.path).sort()).toEqual(['a.tex','b.tex']);
});
test('quoted context is not part of the change',()=>{
  const [added]=swap([],'two\nthree','two\nnew\nthree');expect(viewChange(base,added)).toEqual({line:3,endLine:3,before:'',after:'new',inserted:true});
  const [before]=swap([],'three','new\nthree');expect(viewChange(base,before)).toMatchObject({line:3,before:'',after:'new'});
  const [after]=swap([],'three','three\nnew');expect(viewChange(base,after)).toMatchObject({line:4,before:'',after:'new'});
  const [gone]=swap([],'two\nthree\nfour','two\nfour');expect(viewChange(base,gone)).toMatchObject({line:3,endLine:3,before:'three',after:''});expect(linesLost(base,gone)).toBe(1);
  const [last]=swap([],'two\nthree','two');expect(viewChange(base,last)).toMatchObject({line:3,before:'three',after:''});
  const [part]=swap([],'hre','HRE');expect(viewChange(base,part)).toEqual({line:3,endLine:3,before:'three',after:'tHREe',inserted:false});
});
test('a later repair of the same place joins the earlier one and keeps both reasons',()=>{
  let list=swap([],'three','3\n3b','first');list=swap(list,'3b\nfour','drei\nvier','second');
  expect(list).toHaveLength(1);expect(list[0].why).toBe('first second');
  expect(changedText(base,list,'a.tex')).toBe('one\ntwo\n3\ndrei\nvier\nfive\n');
  expect(swap(list,'3\ndrei\nvier','three\nfour')).toHaveLength(0);
});
test('any series of replacements gives the same text as doing them one by one',()=>{
  let seed=7;const random=(n:number)=>{seed=(seed*1103515245+12345)%2147483648;return seed%n;};
  for(let round=0;round<300;round++) {
    const source=Array.from({length:12},(_,i)=>`line ${i%5}`).join('\n'),texts=new Map([['m',source]]);let plain=source,list:Change[]=[];
    for(let step=0;step<6;step++) {
      const start=random(plain.length+1),end=Math.min(plain.length,start+random(12)),put=['','q','\n','ab\ncd','line 1\n'][random(5)];
      list=addChange(texts,list,{path:'m',start,end,text:put,why:''});plain=plain.slice(0,start)+put+plain.slice(end);
      expect(applyChanges(source,list)).toBe(plain);
    }
    for(let i=1;i<list.length;i++)expect(list[i].start).toBeGreaterThanOrEqual(list[i-1].end);
  }
});
import {followText} from '../../src/components/lab/sourceChanges';
test('changes follow the text when someone wrote elsewhere meanwhile, and are dropped where they wrote',()=>{
  const list=swap(swap([],'two','2'),'five','5'),moved=followText(text,`zero\n${text}`,list);
  expect(moved.lost).toHaveLength(0);expect(applyChanges(`zero\n${text}`,moved.changes)).toBe('zero\none\n2\nthree\nfour\n5\n');
  const edited=text.replace('one','ONE'),partly=followText(text,edited,list);
  expect(partly.lost).toHaveLength(1);expect(applyChanges(edited,partly.changes)).toBe('ONE\ntwo\nthree\nfour\n5\n');
});
