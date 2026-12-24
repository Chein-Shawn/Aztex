import {textsWithoutFile} from '../../src/components/editor/UnfiledTexts';
jest.mock('../../src/hooks/useFileTree',()=>({useFileTree:()=>({fileTree:[],isLoading:false})}));
jest.mock('@/i18n',()=>({t:(key:string)=>key}));
test('shared text stays reachable when its file is gone',()=>{
  const documents=['a','b','c'].map(id=>({id,name:`/${id}.tex`})) as any,file=(documentId:string,more={})=>({id:documentId,name:documentId,path:`/${documentId}`,type:'file',lastModified:0,documentId,...more});
  const tree=[{id:'d',name:'d',path:'/d',type:'directory',lastModified:0,children:[file('a')]},file('b',{isDeleted:true})] as any;
  expect(textsWithoutFile(documents,tree).map(item=>item.id)).toEqual(['b','c']);
});
