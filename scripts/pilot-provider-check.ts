import { pathToFileURL } from 'node:url';
import { incomplete, pilotProviderCheck, report } from './provider-test-core';
export { pilotProviderCheck } from './provider-test-core';

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3 || process.argv[2] !== '--send-test') {
    console.log('Offline. No requests sent. Read the isolated provider check in docs/OWNER-CONSOLE.md.');
  } else {
    pilotProviderCheck(process.env, fetch).then(report).catch(incomplete);
  }
}
