// Operations CLI. Never include the print output or server credentials in a deployment.
import { writeFile } from 'node:fs/promises';
import { getServiceRoleSupabaseClient } from '../lib/supabase/service-role';
import { makePack } from '../lib/tag-print';

async function main() {
  const [op, pack] = process.argv.slice(2);
  if (!['print', 'dispatch'].includes(op) || !pack || !/^[a-f0-9-]{36}$/i.test(pack))
    throw new Error('Expected print or dispatch and the pack UUID');
  const admin = getServiceRoleSupabaseClient();
  if (op === 'dispatch') {
    const { data, error } = await admin
      .from('tag_packs')
      .update({ status: 'dispatched' })
      .eq('id', pack)
      .eq('status', 'printed')
      .select('id')
      .single();
    if (error || !data) throw new Error('Only printed packs can be dispatched.');
    console.log('Dispatched', pack);
    return;
  }
  const { labels, html } = makePack(process.env.NEXT_PUBLIC_SMARTTAG_ORIGIN || '');
  const name = 'private-pack-' + pack + '.html';
  await writeFile(name, html, { flag: 'wx', mode: 0o600 });
  const { error } = await admin.rpc('rd_print_pack', { pack, labels });
  if (error) throw new Error('Do not print. Reconcile the pack and all 50 IDs before retrying.');
  console.log('Registered 50 labels. Print ' + name + ' on A4 at 100%. Keep the print file private.');
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
