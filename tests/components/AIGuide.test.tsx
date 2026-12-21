import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import AIGuide from '../../src/components/lab/AIGuide';
import {connectOpenRouter} from '../../src/components/lab/openRouterAI';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,children,onClose}:any)=>isOpen?<section role='dialog'><button onClick={onClose}>Close</button>{children}</section>:null}));
jest.mock('../../src/components/lab/MacAISetup',()=>({__esModule:true,default:()=> <button>Download helper</button>}));
jest.mock('../../src/components/lab/openRouterAI',()=>({connectOpenRouter:jest.fn(),openRouterAccount:()=>undefined,subscribeOpenRouter:()=>()=>{}}));
test('the home guide connects a personal account before opening a report, without a helper',async()=>{
 (connectOpenRouter as jest.Mock).mockResolvedValue({});render(<AIGuide/>);fireEvent.click(screen.getByText('AI tools'));
 expect(screen.getByText('Free cloud AI')).toBeVisible();expect(screen.queryByRole('button',{name:'Download helper'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Sign in and connect'}));await screen.findByText('Free cloud AI is connected.');
 expect(connectOpenRouter).toHaveBeenCalledTimes(1);
});
test('closing or canceling sign-in leaves the guide usable and ignores a late response',async()=>{
 let finish:((value:any)=>void)|undefined,signal:AbortSignal|undefined;
 (connectOpenRouter as jest.Mock).mockImplementation((value:AbortSignal)=>{signal=value;return new Promise(resolve=>{finish=resolve;});});
 render(<AIGuide/>);fireEvent.click(screen.getByText('AI tools'));fireEvent.click(screen.getByRole('button',{name:'Sign in and connect'}));
 fireEvent.click(screen.getByRole('button',{name:'Cancel connection'}));expect(signal?.aborted).toBe(true);finish?.({});
 await waitFor(()=>expect(screen.getByText('AI sign-in canceled.')).toBeVisible());expect(screen.queryByText('Free cloud AI is connected.')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Close'}));expect(screen.queryByRole('dialog')).toBeNull();
});
