// The reports lying on the home page desk. Each is a real compiled page; lifting
// its corner shows the LaTeX underneath, and scrolling lets the pages rise a little. The page works without this:
// it is loaded afterwards, draws over ordinary pictures, and only draws a frame
// when something moves.
import {AmbientLight,BackSide,CanvasTexture,DirectionalLight,FrontSide,Group,Mesh,MeshLambertMaterial,PCFSoftShadowMap,PerspectiveCamera,PlaneGeometry,Scene,ShadowMaterial,SRGBColorSpace,TextureLoader,WebGLRenderer,type Texture} from 'three';

import {curl,sourceLines} from './paperShape';

export interface PaperSheet {slot:HTMLElement;page:string;/** Address of the LaTeX beneath; without it the corner stays down. */source?:string;}
export interface PaperScene {lift(index:number,on:boolean):void;pick(index:number):void;dispose():void;}

const INK:Record<string,string>={command:'#0d6b57',comment:'#8b9691',text:'#26312d',bracket:'#a4632a'};
function sourceTexture(source:string,ratio:number):Texture {
  const canvas=document.createElement('canvas'),height=1000,width=Math.round(height*ratio),size=ratio>1?34:28,context=canvas.getContext('2d')!;
  canvas.width=width;canvas.height=height;context.fillStyle='#eef4f0';context.fillRect(0,0,width,height);
  context.font=`${size}px ui-monospace,Menlo,Consolas,monospace`;context.textBaseline='top';
  const step=context.measureText('m').width,line=size*1.5,margin=46;
  // The writing is what people recognise, so begin there; a short one sits at the
  // bottom of the sheet, where the corner lifts.
  const rows=Math.floor((height-margin*2)/line),begin=Math.max(0,source.indexOf('\\begin{document}')),first=source.slice(begin).search(/^[^\\%\s].{60,}/m),body=source.slice(begin+(source.length>9000?Math.max(0,first):0)),lines=sourceLines(body,Math.floor((width-margin*1.4)/step),rows);
  lines.forEach((parts,row)=>{
    let x=margin;for(const part of parts){context.fillStyle=INK[part.kind];context.fillText(part.text,x,margin+(rows-lines.length+row)*line);x+=context.measureText(part.text).width;}
  });
  const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;return texture;
}

const REACH=1500,ease=(t:number)=>1-(1-t)**3;
interface Paper {slot:HTMLElement;group:Group;under:Mesh;over:Group;flat:Float32Array;sheet:PlaneGeometry;width:number;height:number;curl:number;goal:number;lift:number;picked:number;hover:boolean;tilt:[number,number];sourced:boolean;}

export async function mountPapers(canvas:HTMLCanvasElement,sheets:PaperSheet[],onReady:()=>void,showHint=true):Promise<PaperScene> {
  const renderer=new WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
  const stop=()=>{renderer.dispose();renderer.forceContextLoss();};
  const scene=new Scene(),camera=new PerspectiveCamera(30,1,100,4000),sun=new DirectionalLight('#fffdf9',2.0);
  let pages:Texture[],sources:string[];
  try{
    const loader=new TextureLoader();
    [pages,sources]=await Promise.all([Promise.all(sheets.map(sheet=>loader.loadAsync(sheet.page))),Promise.all(sheets.map(sheet=>!sheet.source?'':fetch(sheet.source).then(response=>response.ok?response.text():'').catch(()=>'')))]);
  }catch(error){stop();throw error;}
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=PCFSoftShadowMap;
  scene.add(new AmbientLight('#ffffff',1.55),sun,sun.target);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=6;sun.shadow.bias=-.0006;
  const desk=new Mesh(new PlaneGeometry(1,1),new ShadowMaterial({opacity:.34}));desk.receiveShadow=true;desk.position.z=-3;scene.add(desk);

  const papers:Paper[]=sheets.map((sheet,index)=>{
    const image=pages[index].image as HTMLImageElement,ratio=image.width/image.height;
    pages[index].colorSpace=SRGBColorSpace;pages[index].anisotropy=8;
    const sheetGeometry=new PlaneGeometry(ratio,1,30,40),group=new Group(),over=new Group();
    const front=new Mesh(sheetGeometry,new MeshLambertMaterial({map:pages[index],side:FrontSide})),back=new Mesh(sheetGeometry,new MeshLambertMaterial({color:'#f3f1ec',side:BackSide}));
    const under=new Mesh(new PlaneGeometry(ratio,1),new MeshLambertMaterial({map:sourceTexture(sources[index],ratio)}));
    front.castShadow=back.castShadow=under.castShadow=under.receiveShadow=true;
    over.add(front,back);group.add(under,over);scene.add(group);
    return {slot:sheet.slot,group,under,over,flat:new Float32Array(),sheet:sheetGeometry,width:0,height:0,curl:0,goal:0,lift:0,picked:0,hover:false,tilt:[0,0],sourced:Boolean(sources[index])};
  });

  let frame=0,last=0,settled=0,closed=false,pointer:[number,number]=[0,0],lean=0;
  const scroller=canvas.closest('.az-main');
  const wake=()=>{if(!frame&&!closed&&!document.hidden){last=performance.now();frame=requestAnimationFrame(draw);}};
  // One unit is one CSS pixel on the desk, so the sheets follow the page layout.
  function measure(){
    const area=canvas.getBoundingClientRect();if(!area.width||!area.height)return;
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.setSize(area.width,area.height,false);
    camera.aspect=area.width/area.height;camera.fov=2*Math.atan(area.height/2/REACH)*180/Math.PI;camera.position.z=REACH;camera.updateProjectionMatrix();
    desk.scale.set(area.width*1.2,area.height*1.2,1);
    sun.position.set(-260,420,900);const half=Math.max(area.width,area.height)/2+80;Object.assign(sun.shadow.camera,{left:-half,right:half,top:half,bottom:-half,near:100,far:2400});sun.shadow.camera.updateProjectionMatrix();
    papers.forEach((paper,index)=>{
      const box=paper.slot.getBoundingClientRect(),image=pages[index].image as HTMLImageElement,scale=Math.min(box.width/image.width,box.height/image.height);
      const width=image.width*scale,height=image.height*scale;
      paper.group.position.set(box.x+box.width/2-area.x-area.width/2,area.height/2-(box.bottom-height/2-area.y),0);
      if(Math.abs(width-paper.width)<.5&&Math.abs(height-paper.height)<.5)return;
      paper.width=width;paper.height=height;paper.under.scale.set(width/(image.width/image.height),height,1);
      const flat=new PlaneGeometry(width,height,30,40);paper.flat=new Float32Array(flat.attributes.position.array);flat.dispose();paper.curl=-1;
    });
    wake();
  }
  function draw(now:number){
    frame=0;const step=Math.min(.05,(now-last)/1000);last=now;let moving=settled<1;
    settled=Math.min(1,settled+step/.9);
    const near=(from:number,to:number,speed:number)=>{const next=from+(to-from)*(1-Math.exp(-speed*step));if(Math.abs(to-next)<.0008)return to;moving=true;return next;};
    lean=near(lean,Math.min(1,Math.max(0,(scroller?.scrollTop??window.scrollY)/Math.max(1,canvas.clientHeight))),6);
    papers.forEach((paper,index)=>{
      const goal=paper.goal,before=paper.curl;
      paper.curl=before<0?0:near(before,goal,7);
      if(paper.curl!==before){
        const position=paper.sheet.attributes.position;curl(paper.flat,position.array as Float32Array,paper.width,paper.height,paper.curl);
        position.needsUpdate=true;paper.sheet.computeVertexNormals();paper.sheet.computeBoundingSphere();
      }
      paper.lift=near(paper.lift,paper.picked?260:paper.hover?16:0,paper.picked?9:8);
      paper.tilt=[near(paper.tilt[0],paper.hover?pointer[1]*.07:0,8),near(paper.tilt[1],paper.hover?pointer[0]*.09:0,8)];
      const rest=ease(settled),side=index%2?1:-1;
      paper.under.rotation.z=side*(.035*rest+.05*lean);paper.under.position.set(side*-5*rest,-4*rest,0);
      paper.over.rotation.set(paper.tilt[0]-lean*.2,paper.tilt[1],side*-.012*rest);paper.over.position.z=3+paper.lift+lean*(index%2?95:60);
    });
    renderer.render(scene,camera);if(moving)wake();
  }
  const resize=new ResizeObserver(measure);resize.observe(canvas);papers.forEach(paper=>resize.observe(paper.slot));
  const move=(event:PointerEvent)=>{const paper=papers.find(item=>item.hover);if(!paper)return;const box=paper.slot.getBoundingClientRect();pointer=[(event.clientX-box.x)/box.width*2-1,(event.clientY-box.y)/box.height*2-1];wake();};
  window.addEventListener('pointermove',move,{passive:true});window.addEventListener('scroll',wake,{passive:true,capture:true});document.addEventListener('visibilitychange',wake);
  const lost=(event:Event)=>{event.preventDefault();canvas.dispatchEvent(new Event('papers-lost'));};canvas.addEventListener('webglcontextlost',lost);
  measure();cancelAnimationFrame(frame);frame=0;last=performance.now();draw(last);onReady();
  // Shows once, without being asked, that there is something under the page.
  const hint=setTimeout(()=>{if(!showHint||!papers[0]?.sourced||papers.some(paper=>paper.hover))return;papers[0].goal=.42;wake();setTimeout(()=>{if(!papers[0].hover){papers[0].goal=0;wake();}},1100);},700);
  return {
    lift(index,on){const paper=papers[index];paper.hover=on;paper.goal=on&&paper.sourced?.66:0;wake();},
    pick(index){papers[index].picked=1;papers[index].goal=0;wake();},
    dispose(){
      closed=true;clearTimeout(hint);cancelAnimationFrame(frame);resize.disconnect();window.removeEventListener('pointermove',move);window.removeEventListener('scroll',wake,{capture:true});document.removeEventListener('visibilitychange',wake);canvas.removeEventListener('webglcontextlost',lost);
      scene.traverse(item=>{if(item instanceof Mesh){item.geometry.dispose();const material=item.material as MeshLambertMaterial;material.map?.dispose();material.dispose();}});stop();
    },
  };
}
