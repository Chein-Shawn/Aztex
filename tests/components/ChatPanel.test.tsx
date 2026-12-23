import {act,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const mockChat={messages:[] as any[],isConnected:true,sendMessage:jest.fn()};
jest.mock('@src/hooks/useChat',()=>({useChat:()=>mockChat}));
jest.mock('@src/hooks/useAuth',()=>({useAuth:()=>({user:{username:'me'}})}));
jest.mock('@src/hooks/useOffline',()=>({useOffline:()=>({isCollabOfflineMode:false})}));
jest.mock('@src/hooks/useACPConfig',()=>({useACPConfig:()=>({configs:[]})}));
jest.mock('@src/hooks/useAgentDock',()=>({useAgentDock:()=>({docked:false})}));
jest.mock('@src/components/agent/AgentPanel',()=>({__esModule:true,default:()=>null}));
const mockCalls:any[]=[];
jest.mock('@src/components/lab/voiceSession',()=>({VoiceSession:class{closed=false;constructor(public id:string){mockCalls.push(this);}connect(){}close(){this.closed=true;}startCall(){return Promise.resolve();}mute(){}}}));
import ChatPanel from '@src/components/chat/ChatPanel';
beforeAll(()=>{Element.prototype.scrollIntoView=jest.fn();(window as any).RTCPeerConnection=class{};});
beforeEach(()=>{localStorage.clear();mockCalls.length=0;mockChat.messages=[];});
const window_=()=>document.querySelector('.az-chat-window')!;

test('opens from one button and closes completely, by button or Escape',async()=>{
  render(<ChatPanel projectId='r'/>);expect(window_()).not.toBeVisible();
  await userEvent.click(screen.getByRole('button',{name:'Chat'}));expect(window_()).toBeVisible();
  await userEvent.click(screen.getByRole('button',{name:'Close'}));expect(window_()).not.toBeVisible();
  await userEvent.click(screen.getByRole('button',{name:'Chat'}));await userEvent.keyboard('{Escape}');expect(window_()).not.toBeVisible();
});
test('a call goes on while the window is closed, and the button says so',async()=>{
  render(<ChatPanel projectId='r' voice/>);await userEvent.click(screen.getByRole('button',{name:'Chat'}));
  await userEvent.click(screen.getByRole('button',{name:'Start voice call'}));await userEvent.click(screen.getByRole('button',{name:'Close'}));
  expect(mockCalls).toHaveLength(1);expect(mockCalls[0].closed).toBe(false);
  await userEvent.click(screen.getByRole('button',{name:'In call'}));await userEvent.click(screen.getByRole('button',{name:'Leave'}));
  expect(mockCalls[0].closed).toBe(true);expect(document.querySelector('.az-chat-trigger')).toHaveTextContent('Chat');
});
test('leaving the report ends the call',async()=>{
  const {unmount}=render(<ChatPanel projectId='r' voice/>);await userEvent.click(screen.getByRole('button',{name:'Chat'}));
  await userEvent.click(screen.getByRole('button',{name:'Start voice call'}));unmount();expect(mockCalls[0].closed).toBe(true);
});
test('counts only new messages from others until the window is opened',async()=>{
  localStorage.setItem('aztex-chat-seen:r','1000');
  mockChat.messages=[{id:'1',user:'you',content:'old',timestamp:500},{id:'2',user:'you',content:'new',timestamp:2000},{id:'3',user:'me',content:'mine',timestamp:3000}];
  render(<ChatPanel projectId='r'/>);expect(document.querySelector('[data-role=chat-count]')).toHaveTextContent('1');
  await act(async()=>{document.dispatchEvent(new CustomEvent('aztex-open-chat'));});expect(document.querySelector('[data-role=chat-count]')).toBeNull();
});
test('a report kept on this device explains how to chat instead of accepting messages',async()=>{
  render(<ChatPanel projectId='r' local/>);await userEvent.click(screen.getByRole('button',{name:'Chat'}));
  expect(screen.getByRole('textbox')).toBeDisabled();expect(window_()).toHaveTextContent('Connect GitHub');
});
