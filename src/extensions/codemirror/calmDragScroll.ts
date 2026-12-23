// While text is being selected, CodeMirror scrolls as soon as the pointer comes
// within a few pixels of the edge. Here it starts only once the pointer has
// clearly left the text and stayed out for a moment, and it starts slowly.
import {ViewPlugin,type EditorView} from '@codemirror/view';

const FAR=28,WAIT=250;
/** Pixels per step (20 steps a second); 0 inside the threshold. */
export function dragSpeed(pointer:number,start:number,end:number,windowSize:number):number{
  const before=pointer<start,beyond=before?start-pointer:pointer-end;
  if(beyond<=0)return 0;
  // Near the window's edge there may not be room to go the full distance.
  const room=before?start:windowSize-end,past=beyond-Math.min(FAR,Math.max(4,room*.5));
  return past<0?0:(before?-1:1)*Math.min(32,3+past*.3);
}
// Not part of CodeMirror's documented interface; without it, scrolling is as before.
interface Dragging {lastEvent:MouseEvent;setScrollSpeed(x:number,y:number):void;}
export const calmDragScroll=ViewPlugin.fromClass(class {
  private timer:ReturnType<typeof setTimeout>|undefined;
  private readonly down=()=>{
    const drag=(this.view as unknown as {inputState?:{mouseSelection?:Dragging|null}}).inputState?.mouseSelection;
    if(!drag||typeof drag.setScrollSpeed!=='function')return;
    const apply=drag.setScrollSpeed.bind(drag);let since=0;clearTimeout(this.timer);
    drag.setScrollSpeed=(x,y)=>{
      const box=this.view.scrollDOM.getBoundingClientRect(),speed=y||x||since?dragSpeed(drag.lastEvent.clientY,box.top,box.bottom,window.innerHeight):0;
      clearTimeout(this.timer);
      if(!speed||(!x&&!y)){since=0;apply(x&&Math.abs(x)>8?x:0,0);return;}
      since=since||Date.now();const left=WAIT-(Date.now()-since);
      if(left<=0){apply(x,speed);return;}
      apply(0,0);this.timer=setTimeout(()=>apply(x,speed),left);
    };
  };
  private readonly up=()=>clearTimeout(this.timer);
  constructor(private readonly view:EditorView){
    // After CodeMirror's own handler, which creates the drag.
    view.dom.addEventListener('mousedown',this.down);document.addEventListener('mouseup',this.up,true);
  }
  destroy(){clearTimeout(this.timer);this.view.dom.removeEventListener('mousedown',this.down);document.removeEventListener('mouseup',this.up,true);}
});
