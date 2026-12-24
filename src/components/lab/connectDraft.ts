import {prepareWorkspaceBackup} from './localWorkspace';
import {LAB_API,cloudRuntime} from './cloudRuntime';
import {saveWorkspaceIntent} from './workspaceFlow';
/** Takes a draft from this device to the user's GitHub; the home page finishes it after signing in. */
export async function connectDraft(id:string):Promise<void> {
  const draft=await prepareWorkspaceBackup(id);saveWorkspaceIntent({kind:'create',title:draft.name});
  if(cloudRuntime.user)location.assign(location.pathname+'?connect=github');else location.assign(`${LAB_API}/auth/start`);
}
