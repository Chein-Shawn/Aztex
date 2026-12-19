import {render,screen} from '@testing-library/react';
import ReportOpeningProgress from '../../src/components/lab/ReportOpeningProgress';
import ReportSetupFailure from '../../src/components/lab/ReportSetupFailure';
import {ReportSetupError} from '../../src/components/lab/reportProgress';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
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
