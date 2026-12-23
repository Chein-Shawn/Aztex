import {fileStoreService} from '../../services/FileStoreService';
import {gotoEditor} from '../../utils/editorNavigator';

/** Opens a file of the report at a line and marks that line for a moment. */
export async function goToSource(place:{path:string;line:number}):Promise<boolean> {
  const wanted=`/${place.path.replace(/^\/+/,'')}`,file=await fileStoreService.getFileByPath(wanted);
  if(!file||file.isDeleted)return false;
  document.dispatchEvent(new CustomEvent('navigate-to-compiled-file',{detail:{filePath:file.path}}));
  gotoEditor(file.documentId?{kind:'document',documentId:file.documentId}:{kind:'file',fileId:file.id},{line:place.line});
  return true;
}
