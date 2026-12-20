import {mergeProjectMetadata} from '../../../src/utils/projectMetadataUtils';
test('opening a report preserves its shared root, fixed compiler and selection mode',()=>{
  const metadata={name:'Report',description:'',mainFile:'/report.tex',latexEngine:'busytex-luatex' as const,latexEngineMode:'manual' as const};
  expect(mergeProjectMetadata(metadata,{name:'Updated title',latexEngine:undefined})).toEqual({...metadata,name:'Updated title',type:'latex'});
});
