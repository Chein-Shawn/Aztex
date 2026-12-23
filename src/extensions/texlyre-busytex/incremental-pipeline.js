/* Aztex incremental pipeline v1. Memory only; scoped by project, main file,
 * engine and preamble. Source files always override cached auxiliary files. */
(()=>{
  const original=BusytexPipeline.prototype.compile;
  const text=value=>typeof value==='string'?value:new TextDecoder().decode(value);
  const auxiliary=/\.(aux|bbl|out|toc|lof|lot|nav|snm|idx|ind|bcf|run\.xml)$/i;
  BusytexPipeline.prototype.compile=async function(files,main,...args){
    const marker=files.find(file=>file.path==='.aztex-project');
    const root=text(files.find(file=>file.path===main)?.contents||'');
    const preamble=root.split('\\begin{document}')[0];
    const key=marker?`${text(marker.contents)}\n${main}\n${args[5]}\n${preamble}\n${files.filter(f=>/\.(sty|cls)$/i.test(f.path)).map(f=>f.path+text(f.contents)).join('\n')}`:null;
    this._aztexAuxCache??=new Map();
    const saved=key?this._aztexAuxCache.get(key):undefined;
    this._aztexBibSignature=saved?.bibliography;
    const paths=new Set(files.map(f=>f.path));
    const inputs=saved?[...files,...saved.files.filter(f=>!paths.has(f.path))]:files;
    const result=await original.call(this,inputs,main,...args);
    // Files left by a compile with errors may be incomplete; keep the last sound ones.
    if(key&&result.exit_code===0&&!/^! /m.test(result.log)&&this.Module){
      const {FS,PATH}=await this.Module,cache=[];let size=0;
      const walk=directory=>{for(const name of FS.readdir(directory)){if(name==='.'||name==='..')continue;const full=PATH.join(directory,name),stat=FS.stat(full);if(FS.isDir(stat.mode))walk(full);else if(auxiliary.test(name)&&size<16*1024*1024){const contents=Uint8Array.from(FS.readFile(full));size+=contents.length;cache.push({path:full.slice(this.project_dir.length+1),contents});}}};
      walk(this.project_dir);
      if(size<=16*1024*1024){this._aztexAuxCache.delete(key);this._aztexAuxCache.set(key,{files:cache,bibliography:this._aztexBibSignature});while(this._aztexAuxCache.size>3)this._aztexAuxCache.delete(this._aztexAuxCache.keys().next().value);}
    }
    return result;
  };
})();
