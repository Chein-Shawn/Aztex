import {fileStorageEventEmitter} from '../../services/FileStoreService';
import {openPeerProject,peerReport} from './peerRepository';
export interface CloudFile {path:string;sha:string;size:number;documentId?:string;recoverySha?:string;mimeType?:string;lastModified:number;deleted?:boolean;}
export interface CloudStatus {id:string;repo:{id:number;full_name:string};initialized:boolean;generation:number;savedGeneration:number;savedAt:number|null;head:string|null;conflict:string|null;error:string|null;pending:boolean;saving?:boolean;leader?:boolean;}
export const openCloudProject=openPeerProject;
export const downloadCloudFiles=(id:string)=>peerReport(id).downloadFiles();
export const uploadCloudFiles=(id:string)=>peerReport(id).scanFiles();
export const cloudText=(path:string,id:string)=>peerReport(id).text(path.replace(/^\//,''));
export const linkCloudFile=(id:string,path:string)=>peerReport(id).link(path);
export const onLocalFiles=(callback:()=>void)=>fileStorageEventEmitter.onChange(callback);
export const applyReviewedText=(id:string,path:string,base:string,content:string)=>peerReport(id).patch([{path:path.replace(/^\//,''),base,content}]);
