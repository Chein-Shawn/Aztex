import {act,render,screen,fireEvent} from '@testing-library/react';
import AIGuide from '../../src/components/lab/AIGuide';
jest.mock('@/i18n',()=>({t:(key:string)=>key}));
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,children}:any)=>isOpen?<section role='dialog'>{children}</section>:null}));
beforeEach(()=>{localStorage.clear();sessionStorage.clear();});
test('the home page shows the numbered steps where no small window is available',()=>{
  render(<AIGuide/>);fireEvent.click(screen.getByText('AI tools'));
  expect(screen.getByRole('button',{name:'Go to Google'})).toBeVisible();expect(screen.getByLabelText('Gemini key')).toBeVisible();
  expect(screen.queryByText('Open the step-by-step window')).toBeNull();
});
test('a remembered key can be removed from here',()=>{
  localStorage.setItem('aztex-gemini-key','a-test-value-that-is-no-key');render(<AIGuide/>);fireEvent.click(screen.getByText('AI tools'));
  expect(screen.getByText('Gemini is connected.')).toBeVisible();act(()=>{fireEvent.click(screen.getByRole('button',{name:'Remove the Gemini key'}));});
  expect(localStorage.getItem('aztex-gemini-key')).toBeNull();expect(screen.getByLabelText('Gemini key')).toBeVisible();
});
