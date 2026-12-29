'use strict';
// Test process entry point only. Production index.js has no test-auth switch.
if (process.env.NODE_ENV !== 'test' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.SUPABASE_URL ?? '')) {
  throw new Error('Local test endpoint required');
}
// The old-server compatibility variant is exactly the same base server minus
// the single new discriminator assignment. Run in a separate test process.
function runtime(){
  if(process.env.SCHACHSPUR_OLD_SERVER_TEST!=='true')return require('../index');
  const Module=require('node:module'),fs=require('node:fs'),path=require('node:path');
  const file=require.resolve('../index');
  const source=fs.readFileSync(file,'utf8');
  const marker="      activeRooms.get(roomId).isPrivate = 'challenge';\n";
  if(source.split(marker).length!==2)throw new Error('Expected exactly one Schachspur server assignment');
  const old=new Module(file,module);old.filename=file;old.paths=Module._nodeModulePaths(path.dirname(file));
  old._compile(source.replace(marker,''),file);return old.exports;
}
const { server, recoveryReady, durableGames, setTokenVerifier } = runtime();
const users = {
  white: '11111111-1111-4111-8111-111111111111',
  black: '22222222-2222-4222-8222-222222222222',
  stranger: '33333333-3333-4333-8333-333333333333',
};
setTokenVerifier(async token => users[token] ? { id: users[token] } : null);
// Explicit recovery requests are confined to this loopback test entry point.
process.on('message', async message => {
  if (message?.type !== 'recover') return;
  await durableGames.recover();
  process.send({ type: 'recovered' });
});
recoveryReady.then(() => server.listen(0, '127.0.0.1', () => {
  process.send({ port: server.address().port });
}));
