import type {DocumentList} from '../types/documents';
type Metadata=NonNullable<DocumentList['projectMetadata']>;
// Opening a report supplies list metadata, not a replacement for its shared compiler settings.
export function mergeProjectMetadata(current:Metadata|undefined,incoming:Partial<Metadata>):Metadata{
  const defined=Object.fromEntries(Object.entries(incoming).filter(([,value])=>value!==undefined));
  return {...current,...defined,name:incoming.name||current?.name||'Untitled Project',description:incoming.description??current?.description??'',type:incoming.type||current?.type||'latex'};
}
