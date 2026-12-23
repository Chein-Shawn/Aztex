// Where each person is writing: a file and a line, shared only between the open
// browsers of a report and gone when they close.
import type {Awareness} from 'y-protocols/awareness';
import {fileStoreService} from '../../services/FileStoreService';
import {gotoEditor} from '../../utils/editorNavigator';
export interface PeerPlace {client:number;name:string;color:string;path?:string;line?:number;}
export const cursorEvent='aztex-cursor';
export function readPlaces(awareness:Pick<Awareness,'getStates'|'clientID'>):PeerPlace[]{
  const people:PeerPlace[]=[];
  for(const [client,state] of awareness.getStates()){
    if(client===awareness.clientID)continue;
    const place=state.place,known=place&&typeof place.path==='string'&&place.path.length<513&&Number.isSafeInteger(place.line)&&place.line>0;
    const color=/^#[0-9a-f]{3,8}$/i.test(state.user?.color)?state.user.color:'#17675b';
    people.push({client,name:String(state.user?.name||state.name||'').slice(0,40),color,...(known?{path:place.path,line:place.line}:{})});
  }
  return people.sort((a,b)=>a.client-b.client);
}
// Tells the others where the cursor is, at most a few times a second.
export function sharePlace(awareness:Awareness):()=>void{
  let next:{documentId:string;line:number}|undefined,timer:ReturnType<typeof setTimeout>|undefined,closed=false;const paths=new Map<string,string>();
  const send=async()=>{
    timer=undefined;const place=next;if(!place)return;
    let path=paths.get(place.documentId);
    if(!path){path=(await fileStoreService.getAllFiles(false,false,false)).find(file=>file.documentId===place.documentId&&!file.isDeleted)?.path;if(path)paths.set(place.documentId,path);}
    if(path&&!closed&&next===place)awareness.setLocalStateField('place',{path,line:place.line});
  };
  const moved=(event:Event)=>{next=(event as CustomEvent).detail;timer??=setTimeout(()=>void send().catch(()=>{}),250);};
  document.addEventListener(cursorEvent,moved);
  return()=>{closed=true;clearTimeout(timer);document.removeEventListener(cursorEvent,moved);};
}
export async function goToPlace(place:PeerPlace){
  if(!place.path||!place.line)return;
  const file=(await fileStoreService.getAllFiles(false,false,false)).find(item=>item.path===place.path&&!item.isDeleted);if(!file)return;
  document.dispatchEvent(new CustomEvent('navigate-to-compiled-file',{detail:{filePath:file.path}}));
  gotoEditor(file.documentId?{kind:'document',documentId:file.documentId}:{kind:'file',fileId:file.id},{line:place.line});
}
