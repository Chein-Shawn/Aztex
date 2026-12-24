/** @jest-environment node */
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
const box:any=vm.createContext({TextDecoder,TextEncoder,performance,Blob,Response,CompressionStream,DecompressionStream,BusytexPipeline:class{compile(){return null;}_run_cmd(){return null;}}});
box.self=box;vm.runInContext(readFileSync('src/extensions/texlyre-busytex/live-engine.js','utf8'),box);
const {relieve,lighten}=box.aztexLive,WIDTH=400,HEIGHT=300;
const chunk=(name:string,data:Buffer)=>{const all=Buffer.alloc(data.length+12);all.writeUInt32BE(data.length);all.write(name,4,'latin1');data.copy(all,8);all.writeUInt32BE(crc32(all.subarray(4,-4)),data.length+8);return all;};
const foresee=(filter:number,left:number,up:number,corner:number)=>{if(filter===4){const p=left+up-corner,a=Math.abs(p-left),b=Math.abs(p-up),c=Math.abs(p-corner);return a<=b&&a<=c?left:b<=c?up:corner;}return [0,left,up,(left+up)>>1][filter];};
/** A picture whose rows use all five filters in turn. */
function png(channels:number,alpha:(x:number,y:number)=>number=()=>255,extra:Buffer[]=[]){
  const pixels=Buffer.alloc(WIDTH*HEIGHT*channels),line=WIDTH*channels,rows=Buffer.alloc((line+1)*HEIGHT),head=Buffer.alloc(13);
  for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)for(let c=0;c<channels;c++)pixels[y*line+x*channels+c]=c===3?alpha(x,y):x*(c+1)+y*3;
  for(let y=0;y<HEIGHT;y++){rows[y*(line+1)]=y*2%5;for(let i=0;i<line;i++){const at=y*line+i,left=i>=channels?pixels[at-channels]:0,up=y?pixels[at-line]:0,corner=y&&i>=channels?pixels[at-line-channels]:0;rows[y*(line+1)+1+i]=pixels[at]-foresee(y*2%5,left,up,corner);}}
  head.writeUInt32BE(WIDTH);head.writeUInt32BE(HEIGHT,4);head[8]=8;head[9]=channels===4?6:2;const data=deflateSync(rows);
  return new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),...extra,chunk('IDAT',data.subarray(0,1000)),chunk('IDAT',data.subarray(1000)),chunk('IEND',Buffer.alloc(0))]));
}
function read(bytes:Uint8Array){
  const file=Buffer.from(bytes),parts:Buffer[]=[],names:string[]=[];
  for(let at=8;at<file.length;){const size=file.readUInt32BE(at),name=file.toString('latin1',at+4,at+8);expect(file.readUInt32BE(at+8+size)).toBe(crc32(file.subarray(at+4,at+8+size)));names.push(name);if(name==='IDAT')parts.push(file.subarray(at+8,at+8+size));at+=size+12;}
  const channels=file[25]===6?4:3,line=WIDTH*channels,rows=inflateSync(Buffer.concat(parts)),pixels=Buffer.alloc(line*HEIGHT);
  for(let y=0;y<HEIGHT;y++)for(let i=0;i<line;i++){const at=y*line+i;pixels[at]=rows[y*(line+1)+1+i]+foresee(rows[y*(line+1)],i>=channels?pixels[at-channels]:0,y?pixels[at-line]:0,y&&i>=channels?pixels[at-line-channels]:0);}
  return {channels,names,pixels:channels===3?pixels:Buffer.from(pixels.filter((_,index)=>index%4!==3))};
}
test('an empty transparency layer is taken off and every colour stays the same',async()=>{
  const before=png(4,()=>255,[chunk('pHYs',Buffer.from([0,0,46,35,0,0,46,35,1]))]),{light,page}=await relieve(before),after=read(light);
  expect(after.channels).toBe(3);expect(after.names).toEqual(['IHDR','pHYs','IDAT','IEND']);expect(after.pixels.equals(read(before).pixels)).toBe(true);
  // 400 dots at 300 dots per inch are 96 points.
  expect(Buffer.from(page).toString('latin1')).toMatch(/^%PDF-1\.5[\s\S]*MediaBox\[0 0 96\.\d+ 72\.\d+\]/);
});
test.each([['the first dot',0,0],['a dot inside',217,140],['the last dot',WIDTH-1,HEIGHT-1]])('a picture with even %s see-through is left alone',async(_name,x,y)=>{
  for(let row=0;row<5;row++){const at=Math.min(HEIGHT-1,Number(y)+row);expect(await relieve(png(4,(px,py)=>px===x&&py===at?254:255))).toEqual({});}
});
test('a colour profile is kept, so such a picture only loses the layer',async()=>{
  const {light,page}=await relieve(png(4,()=>255,[chunk('gAMA',Buffer.from([0,0,177,143]))]));expect(read(light).names).toContain('gAMA');expect(page).toBeUndefined();
});
test('a picture without the layer is not rewritten, only packed for the converter',async()=>{const {light,page}=await relieve(png(3));expect(light).toBeUndefined();expect(page.length).toBeGreaterThan(1000);});
test('damaged and foreign files pass through',async()=>{
  const good=png(4),files=[{path:'cut.png',contents:good.slice(0,good.length>>1)},{path:'text.png',contents:new TextEncoder().encode('not a picture '.repeat(20))},{path:'main.tex',contents:'x'},{path:'folder.png',contents:null}];
  const after=await lighten(files);files.forEach((file,index)=>expect(after[index]).toBe(file));
});
test('a changed picture is looked at again',async()=>{
  const [first]=await lighten([{path:'a.png',contents:png(4)}]),[again]=await lighten([{path:'a.png',contents:png(4)}]);expect(again.contents).toBe(first.contents);
  const clear=png(4,()=>100),[third]=await lighten([{path:'a.png',contents:clear}]);expect(third.contents).toBe(clear);
});
