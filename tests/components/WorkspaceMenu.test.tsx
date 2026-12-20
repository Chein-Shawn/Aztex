import {useState} from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import {createPortal} from 'react-dom';
import Modal from '../../src/components/common/Modal';
import WorkspaceMenu from '../../src/components/common/WorkspaceMenu';

// A child may open a portal dialog. Closing its parent menu must not destroy
// the dialog's state when the reader clicks into that dialog.
function NestedDialog(){const [open,setOpen]=useState(false);return <><button onClick={()=>setOpen(true)}>Open backup</button>{open&&createPortal(<div role='dialog'><input aria-label='Backup name'/></div>,document.body)}</>;}
test('a nested portal remains open after the parent popover closes',()=>{
  render(<WorkspaceMenu label='Workspace options'><NestedDialog/></WorkspaceMenu>);
  fireEvent.click(screen.getByRole('button',{name:'Workspace options'}));
  fireEvent.click(screen.getByRole('button',{name:'Open backup'}));
  fireEvent.mouseDown(screen.getByRole('textbox',{name:'Backup name'}));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('button',{name:'Workspace options'})).toHaveAttribute('aria-expanded','false');
});

test('an inactive persistent menu does not swallow Escape from a modal',()=>{
 const close=jest.fn();
 render(<><WorkspaceMenu label='Tools'><button>Nested action</button></WorkspaceMenu><Modal isOpen onClose={close} title='Versions'>Version list</Modal></>);
 fireEvent.keyDown(document,{key:'Escape'});
 expect(close).toHaveBeenCalledTimes(1);
});
