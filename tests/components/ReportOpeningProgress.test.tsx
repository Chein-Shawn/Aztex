import {render,screen} from '@testing-library/react';
import ReportOpeningProgress from '../../src/components/lab/ReportOpeningProgress';
import ReportSetupFailure from '../../src/components/lab/ReportSetupFailure';
import {ReportSetupError} from '../../src/components/lab/reportProgress';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,args:Record<string,unknown>={})=>key.replace(/\{\{(\w+)\}\}/g,(_,name)=>String(args[name]??''))})}));
test('shows real transfer progress and the current stage, not an invented overall percentage',()=>{
  render(<ReportOpeningProgress repository='student/report' progress={{stage:'template',loadedBytes:524288,totalBytes:1048576}}/>);
  expect(screen.getByText('Downloading report template')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value','524288');
  expect(screen.getByRole('progressbar')).toHaveAttribute('max','1048576');
  expect(screen.getByText('0.5 / 1.0 MiB')).toBeInTheDocument();
});
test('failure names the failed file and stage while keeping an active claim protected',()=>{
  const {rerender}=render(<ReportSetupFailure error={new ReportSetupError('Disk quota exceeded',{stage:'local',file:'main.tex'})} onRetry={()=>{}}/>);
  expect(screen.getByRole('alert')).toHaveTextContent('main.tex');expect(screen.getByText('Disk quota exceeded')).toBeInTheDocument();
  rerender(<ReportSetupFailure error={new ReportSetupError('Reserved',{stage:'lock'},Date.now()+60000,409)} onRetry={()=>{}}/>);
  expect(screen.getByRole('button')).toBeDisabled();
});
test('first opening explains the GitHub backup as step four of five without an elapsed timer',()=>{
  render(<ReportOpeningProgress repository='student/report' progress={{stage:'backup',firstOpening:true}}/>);
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.getByText('First opening: backing up report to GitHub')).toBeInTheDocument();
  expect(screen.getByText('Step 4 of 5: First GitHub backup')).toBeInTheDocument();
  expect(screen.queryByText(/Elapsed/)).not.toBeInTheDocument();
  expect(document.querySelector('[aria-current="step"]')).toHaveTextContent('First GitHub backup');
});
test('an established report describes version checking rather than another initial upload',()=>{
  render(<ReportOpeningProgress repository='student/report' progress={{stage:'backup'}}/>);
  expect(screen.getByText('Checking the latest GitHub version')).toBeInTheDocument();
  expect(screen.getByText('Step 4 of 5: Confirm GitHub backup')).toBeInTheDocument();
  expect(screen.queryByText('First opening: backing up report to GitHub')).not.toBeInTheDocument();
});
