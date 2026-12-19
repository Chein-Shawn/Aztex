import {render,screen,fireEvent} from '@testing-library/react';
import GitHubPermissionHelp from '../../src/components/lab/GitHubPermissionHelp';
import Modal from '../../src/components/common/Modal';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('@/i18n',()=>({t:(key:string)=>key}));

test('permission details open on demand and Escape preserves the report setup dialog',()=>{
  const onClose=jest.fn();
  render(<Modal isOpen onClose={onClose} title='New report'><GitHubPermissionHelp/></Modal>);
  expect(screen.queryByRole('dialog',{name:'GitHub permissions'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Why these permissions?'));
  expect(screen.getByRole('dialog',{name:'GitHub permissions'})).toBeInTheDocument();
  expect(screen.getByText('Access is the intersection of your permissions and the app’s permissions.')).toBeInTheDocument();
  expect(screen.getByText(/private repositories A and B/)).toBeInTheDocument();
  fireEvent.keyDown(document,{key:'Escape'});
  expect(screen.queryByRole('dialog',{name:'GitHub permissions'})).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByText('Why these permissions?')).toHaveFocus();
});
