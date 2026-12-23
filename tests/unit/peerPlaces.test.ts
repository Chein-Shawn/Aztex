jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getAllFiles:async()=>[{path:'/main.tex',documentId:'d1'}]}}));
import {readPlaces,sharePlace} from '../../src/components/lab/peerPlaces';
test('shows other people only, and nothing that is not a real place',()=>{
  const states=new Map<number,any>([[1,{user:{name:'me'}}],[3,{user:{name:'Amy',color:'#c0392b'},place:{path:'/main.tex',line:42}}],[2,{user:{name:'Bo',color:'url(x)'},place:{path:'/main.tex',line:-1}}]]);
  expect(readPlaces({clientID:1,getStates:()=>states} as any)).toEqual([{client:2,name:'Bo',color:'#17675b'},{client:3,name:'Amy',color:'#c0392b',path:'/main.tex',line:42}]);
});
test('sends the newest cursor position with its file, and stops when the report closes',async()=>{
  jest.useFakeTimers();const set=jest.fn(),stop=sharePlace({setLocalStateField:set} as any);const move=(line:number)=>document.dispatchEvent(new CustomEvent('aztex-cursor',{detail:{documentId:'d1',line}}));
  move(1);move(2);move(7);await jest.advanceTimersByTimeAsync(300);expect(set.mock.calls).toEqual([['place',{path:'/main.tex',line:7}]]);
  move(8);stop();await jest.advanceTimersByTimeAsync(300);move(9);await jest.advanceTimersByTimeAsync(300);expect(set).toHaveBeenCalledTimes(1);jest.useRealTimers();
});
