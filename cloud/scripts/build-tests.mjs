import {spawnSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
for(const [config,name]of [['wrangler.jsonc','peer'],['wrangler.legacy-test.jsonc','legacy']]){
  mkdirSync('.test-build',{recursive:true});
  const result=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--dry-run','--config',config,'--outdir',`.test-build/${name}`],{stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true',WRANGLER_LOG_PATH:'.test-build/wrangler.log'}});
  if(result.status!==0)process.exit(result.status||1);
}
