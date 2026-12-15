import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..',import.meta.url)));
const live = ['billing-access.integration.test.ts','customer-multi-tenant-isolation.test.ts','live-e2e-workflow.test.ts'];
const files = readdirSync('test').filter(f=>f.endsWith('.test.ts')).sort();
const local = files.filter(f=>!live.includes(f));
const integration = process.argv.includes('--integration');
if (process.argv.includes('--list')) {
  console.log('Local tests',local,'Supabase integration tests',live);
  console.log('Additional diagnostics',readdirSync('test').filter(f=>!files.includes(f)),readdirSync('scripts'));
  process.exit(0);
}
if (integration && (!existsSync('.env.local') || process.env.RD_TEST_WORKSPACE !== 'disposable')) {
  console.error('Integration tests create test accounts and records. Configure a disposable Supabase project in .env.local and set RD_TEST_WORKSPACE=disposable.');
  process.exit(1);
}
const tests=integration?live:local;
const failed=[];
for(const file of tests){
  console.log('\nRunning',file);
  const result=spawnSync(process.execPath,['--import','tsx','test/'+file],{stdio:'inherit'});
  if(result.error) console.error(result.error);
  if(result.status!==0) failed.push(file);
}
console.log('\n'+(tests.length-failed.length)+'/'+tests.length+' '+(integration?'integration':'local')+' test files passed.');
if(!integration) console.log('Separate integration tests (npm run test:integration) — '+live.join(', '));
if(failed.length){ console.error('Failed',failed);process.exitCode=1; }
