import {watchAutoCompile} from '../../src/services/AutoCompileScheduler';
test('debounces source edits, ignores compiler output and isolates another project',()=>{
  jest.useFakeTimers();const queue=jest.fn(),stop=watchAutoCompile('project',queue);
  try{
    jest.advanceTimersByTime(1200);expect(queue).toHaveBeenCalledTimes(1);queue.mockClear();
    for(let i=0;i<4;i++){document.dispatchEvent(new CustomEvent('aztex-source-changed',{detail:{projectId:'project'}}));jest.advanceTimersByTime(200);}
    jest.advanceTimersByTime(1200);expect(queue).toHaveBeenCalledTimes(1);queue.mockClear();
    document.dispatchEvent(new CustomEvent('aztex-source-changed',{detail:{projectId:'other'}}));document.dispatchEvent(new CustomEvent('file-saved',{detail:{path:'/.texlyre_src/output.pdf'}}));
    jest.advanceTimersByTime(2000);expect(queue).not.toHaveBeenCalled();
  }finally{stop();jest.useRealTimers();}
});

test('reconfiguring an already started report can skip initial compilation while retaining edit-triggered compilation',()=>{
  jest.useFakeTimers();const queue=jest.fn(),stop=watchAutoCompile('project',queue,()=>1200,false);
  try{jest.advanceTimersByTime(1500);expect(queue).not.toHaveBeenCalled();document.dispatchEvent(new CustomEvent('aztex-source-changed',{detail:{projectId:'project'}}));jest.advanceTimersByTime(1200);expect(queue).toHaveBeenCalledTimes(1);}finally{stop();jest.useRealTimers();}
});
