// What the cards at the top of the home page show: the first page of each report.
import {useEffect,useState} from 'react';
import {fetchPages,plainPage,releasePages,reportPages,type Thumbnail} from './reportThumbnails';

const saving=()=>Boolean((navigator as {connection?:{saveData?:boolean}}).connection?.saveData);
/** Pictures for these reports; `ready` once those kept on this device are known. */
export function useReportPages(ids:string[],/** Reports on GitHub may have a saved PDF to draw. */remote=false) {
  const key=ids.join('\n'),[state,setState]=useState<{key:string;pages:Map<string,Thumbnail>}>();
  useEffect(()=>{
    let active=true,shown:Map<string,Thumbnail>|undefined;const wanted=key?key.split('\n'):[];
    const show=async()=>{const pages=await reportPages(wanted);if(!active){releasePages(pages);return pages;}if(shown)releasePages(shown);shown=pages;setState({key,pages});return pages;};
    void show().then(async pages=>{
      const absent=wanted.filter(id=>!pages.has(id));
      if(remote&&active&&absent.length&&!saving()&&await fetchPages(absent,async id=>(await import('./previewBackup')).newestPdf(`/repos/${id}`),()=>active)&&active)await show();
    });
    return()=>{active=false;if(shown)releasePages(shown);};
  },[key,remote]);
  const ready=state?.key===key;
  return {ready,pages:state?.pages,page:(id:string,title:string):Thumbnail=>(ready?state!.pages.get(id):undefined)||{image:plainPage(title)}};
}
