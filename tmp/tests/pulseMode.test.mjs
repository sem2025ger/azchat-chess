import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPulseDemo } from '../src/components/schachTreff/schachspur/pulseMode.ts';
const args=['true','https://chessaz-deutsch-qa-api.onrender.com','https://iukmpcytsuofqhxsumbu.supabase.co','chessaz-preview-workspace-abc-123-semov20207-3068s-projects.vercel.app','?pulse-demo=1'];
test('synthetic Pulse needs every isolated preview gate',()=>{
  assert.equal(isPulseDemo(...args),true);
  for(const [i,v] of [[0,'false'],[1,'https://chessaz-api.onrender.com'],[2,'https://example.supabase.co'],[3,'chessaz.de'],[3,'chessaz-preview-workspace-abc-semov20207-3068s-projects.vercel.app.attacker.test'],[4,''],[4,'?pulse-demo=0']]){
    const changed=[...args];changed[i]=v;assert.equal(isPulseDemo(...changed),false);
  }
});
test('synthetic data paths do not call the protected real API or history RPC',()=>{
  const s=readFileSync(new URL('../src/components/schachTreff/schachspur/Pulse.tsx',import.meta.url),'utf8');
  assert.match(s,/if\(isDemo\)return demoGames\.find/);
  assert.match(s,/if\(isDemo\)\{known\.current='demo';setOwner\('demo'\);return\}/);
  assert.match(s,/if\(isDemo\)return;\s*const a=new AbortController/);
  assert.match(s,/if\(!isDemo\)await request\('\/access',a\.signal,owner\)/);
  assert.match(s,/else if\(isDemo\)\{\s*for\(const g of demoGames\)/);
  assert.match(s,/player\?\(isDemo\?/);
  assert.match(s,/\{id:g\.id,anchor:g\.anchor\}/);
});

test('demo is a separate desktop-only review entry; real entry retains owner gate',()=>{
  const screen=readFileSync(new URL('../src/screens/SchachTreffDesktop.tsx',import.meta.url),'utf8');
  assert.match(screen, /desktop && v2Enabled && schachspurEnabled && \(\(member && import\.meta\.env\.VITE_CHESSAZ_PULSE_QA === 'true'\) \|\| pulseDemo\(\)\)/);
  const source=readFileSync(new URL('../src/components/schachTreff/schachspur/Pulse.tsx',import.meta.url),'utf8');
  assert.match(source,/const x=await request\('\/access',abort\.signal,s\.user\.id\)/);
  assert.match(source,/if\(!owner\|\|\(isDemo&&owner!=='demo'\)\|\|\(!isDemo&&owner==='demo'\)\)return null/);
});
