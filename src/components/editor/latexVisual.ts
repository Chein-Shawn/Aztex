import {recordEditable} from '../lab/performance';
import {fileStoreService} from '../../services/FileStoreService';
import {t} from '@/i18n';
import {StateEffect,StateField,type EditorState} from '@codemirror/state';
import {Decoration,EditorView,WidgetType,ViewPlugin,type ViewUpdate,type DecorationSet} from '@codemirror/view';
import katex from 'katex';
import 'katex/dist/katex.min.css';
export const visualModeEffect=StateEffect.define<boolean>();
const pointerReleased=StateEffect.define<null>();
export interface VisualRange {from:number;to:number;kind:string;body:string;}
export function visualRanges(source:string):VisualRange[]{
  if(source.length>300000)return [];
  const result:VisualRange[]=[];
  const add=(pattern:RegExp,kind:string)=>{for(const match of source.matchAll(pattern)){
    const from=match.index!,to=from+match[0].length,lineStart=source.lastIndexOf('\n',from-1)+1;
    if(/(^|[^\\])%/.test(source.slice(lineStart,from))||result.some(r=>from<r.to&&to>r.from))continue;
    result.push({from,to,kind,body:match[1]||''});
  }};
  const begin=[...source.matchAll(/\\begin\s*\{document\}/g)].find(m=>!/(^|[^\\])%/.test(source.slice(source.lastIndexOf('\n',m.index!-1)+1,m.index)));
  if(begin&&begin.index!>0)result.push({from:0,to:begin.index!+begin[0].length,kind:'preamble',body:''});
  add(/^[ \t]*%[^\n]*(?:\n[ \t]*%[^\n]*)*/gm,'comment');
  add(/\\includegraphics(?:\[[^\]]*\])?\{([^{}]+)\}/g,'image');
  add(/\\\[([\s\S]*?)\\\]/g,'display');
  add(/\$\$([\s\S]*?)\$\$/g,'display');
  add(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g,'display');
  add(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g,'list');
  add(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g,'ordered');
  add(/\\begin\{tabular\}\{[^{}]*\}([\s\S]*?)\\end\{tabular\}/g,'table');
  add(/\\section\*?\{([^{}]*)\}/g,'heading');
  add(/\\subsection\*?\{([^{}]*)\}/g,'subheading');
  add(/\\textbf\{([^{}]*)\}/g,'bold');
  add(/\\(?:emph|textit)\{([^{}]*)\}/g,'italic');
  add(/(?<![\\$])\$(?!\$)([^$\n]+)(?<!\\)\$(?!\$)/g,'math');
  return result.sort((a,b)=>a.from-b.from);
}
class LatexWidget extends WidgetType {
  private images=new WeakMap<HTMLElement,{disposed:boolean;url?:string}>();
  constructor(readonly range:VisualRange){super();}
  destroy(dom:HTMLElement){const image=this.images.get(dom);if(image){image.disposed=true;if(image.url)URL.revokeObjectURL(image.url);}}
  eq(other:LatexWidget){return this.range.kind===other.range.kind&&this.range.body===other.range.body&&this.range.from===other.range.from;}
  toDOM(view:EditorView){
    const r=this.range,element=document.createElement('span');element.className=`az-visual-fragment az-visual-${r.kind}`;element.tabIndex=0;element.setAttribute('role','button');element.setAttribute('aria-label',t("Edit this LaTeX fragment"));// Images show their own preview on hover.
    if(r.kind!=='image')element.title=t("Click to edit; original source is preserved");
    if(r.kind==='preamble')element.textContent=t('Document settings · click to edit');
    else if(r.kind==='comment')element.textContent=t('Comment · click to edit');
    else if(r.kind==='image'){
      element.textContent=r.body;const imageState={disposed:false,url:undefined as string|undefined};this.images.set(element,imageState);
      if(!r.body.includes('..')&&!r.body.includes(':')&&/\.(png|jpe?g)$/i.test(r.body))void fileStoreService.getFileByPath('/'+r.body.replace(/^\//,'')).then(file=>{
        if(imageState.disposed||!file?.content||typeof file.content==='string'||file.content.byteLength>8*1048576)return;
        imageState.url=URL.createObjectURL(new Blob([file.content],{type:/\.png$/i.test(r.body)?'image/png':'image/jpeg'}));const image=document.createElement('img');image.src=imageState.url;image.alt=r.body;image.loading='lazy';element.replaceChildren(image);
      }).catch(()=>{});
    }
    else if(['math','display'].includes(r.kind)){try{element.innerHTML=katex.renderToString(r.body,{displayMode:r.kind==='display',throwOnError:true,trust:false,strict:'ignore',maxExpand:1000});}catch{element.textContent=r.body;}}
    else if(['list','ordered'].includes(r.kind)){const list=document.createElement(r.kind==='list'?'ul':'ol');for(const text of r.body.split(/\\item\s*/).slice(1)){const li=document.createElement('li');li.textContent=text.trim();list.append(li);}element.append(list);}
    else if(r.kind==='table'){const table=document.createElement('table');for(const row of r.body.replace(/\\(?:toprule|midrule|bottomrule|hline)/g,'').split('\\\\').filter(x=>x.trim())){const tr=document.createElement('tr');for(const value of row.split('&')){const cell=document.createElement('td');cell.textContent=value.trim();tr.append(cell);}table.append(tr);}element.append(table);}
    else element.textContent=r.body;
    const edit=()=>{view.dispatch({selection:{anchor:Math.min(r.to-1,r.from+2)},scrollIntoView:true});view.focus();};
    element.addEventListener('mousedown',e=>{e.preventDefault();edit();});element.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();edit();}});return element;
  }
  ignoreEvent(){return true;}
}
// A cursor opens the fragment it touches. Selected text opens one only when the
// selection ends inside it, so selecting across formulas does not move the page.
const opens=(s:{from:number;to:number;empty:boolean},r:VisualRange)=>s.empty?s.from<=r.to&&s.to>=r.from:(s.from>r.from&&s.from<r.to)||(s.to>r.from&&s.to<r.to);
function decorate(state:EditorState,enabled:boolean):DecorationSet{
  if(!enabled)return Decoration.none;
  const ranges=visualRanges(state.doc.toString()).filter(r=>!state.selection.ranges.some(s=>opens(s,r)));
  return Decoration.set(ranges.map(r=>Decoration.replace({widget:new LatexWidget(r)}).range(r.from,r.to)),true);
}
export const latexVisualField=StateField.define<{enabled:boolean;decorations:DecorationSet}>({
  create(state){const enabled=localStorage.getItem('aztex-editor-mode')!=='source';return {enabled,decorations:decorate(state,enabled)};},
  update(value,tr){let enabled=value.enabled;for(const effect of tr.effects)if(effect.is(visualModeEffect))enabled=effect.value;const released=tr.effects.some(effect=>effect.is(pointerReleased));
    // Nothing opens or closes while the mouse button is down.
    if(enabled===value.enabled&&!tr.docChanged&&!released&&tr.isUserEvent('select.pointer'))return value;
    if(enabled!==value.enabled||tr.docChanged||tr.selection||released)return {enabled,decorations:decorate(tr.state,enabled)};return value;},
  provide:field=>EditorView.decorations.from(field,value=>value.decorations),
});

// Yjs can deliver the initial text after EditorView construction. Place the first
// visual caret only after that text exists; never move a user's later selection.
export const visualInitialCaret=ViewPlugin.fromClass(class {
  private done=false;private destroyed=false;
  constructor(view:EditorView){this.prepare(view);}
  update(update:ViewUpdate){this.prepare(update.view);}
  destroy(){this.destroyed=true;}
  private prepare(view:EditorView){
    if(this.done||!view.state.doc.length)return;this.done=true;
    const state=view.state,enabled=state.field(latexVisualField,false)?.enabled;
    const preamble=visualRanges(state.doc.toString()).find(r=>r.kind==='preamble');
    queueMicrotask(()=>{if(this.destroyed)return;if(enabled&&preamble&&view.state.doc===state.doc&&view.state.selection.main.head===0)view.dispatch({selection:{anchor:Math.min(state.doc.length,preamble.to+1)},scrollIntoView:true});recordEditable();});
  }
});

// Opens what the cursor ended up in, once the mouse button is up.
export const visualPointer=ViewPlugin.fromClass(class {
  private pending=false;private timer:ReturnType<typeof setTimeout>|undefined;
  private readonly up=()=>{if(!this.pending)return;this.pending=false;this.timer=setTimeout(()=>this.view.dispatch({effects:pointerReleased.of(null)}));};
  constructor(private readonly view:EditorView){document.addEventListener('mouseup',this.up);}
  update(update:ViewUpdate){if(update.transactions.some(tr=>tr.isUserEvent('select.pointer')))this.pending=true;}
  destroy(){clearTimeout(this.timer);document.removeEventListener('mouseup',this.up);}
});
