import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPulseDemo, pulseChatDestination } from '../src/components/schachTreff/schachspur/pulseMode.ts';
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

test('statistics toggles only its window size and reuses localized GameViewer labels',()=>{
  const base='../src/components/schachTreff/schachspur/';
  const source=readFileSync(new URL(base+'Pulse.tsx',import.meta.url),'utf8');
  const css=readFileSync(new URL(base+'pulse.css',import.meta.url),'utf8');
  assert.match(source,/\[full,setFull\]=useState\(false\)/);
  assert.match(source,/aria-label=\{full\?s.restore:s.expand\}/);
  assert.match(source,/aria-pressed=\{full\}/);
  assert.match(source,/onClick=\{\(\)=>setFull\(value=>!value\)\}/);
  assert.match(source,/event.preventDefault\(\);\s*if\(full\)setFull\(false\);else close\(\)/);
  assert.match(css,/dialog\.pulse\.pulse-full\{[^}]*width:100vw;[^}]*height:100dvh/);
});
test('subdued text and live-status palette retains minimum contrast',()=>{
  const luminance=hex=>{
    const rgb=hex.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
  };
  const css=readFileSync(new URL('../src/components/schachTreff/schachspur/pulse.css',import.meta.url),'utf8');
  for(const fg of ['ded9cf','c1bdb5','c4c0b9','d8d4cb','dfdbd3','c0bcb5','9bc5a8']){
    assert.ok(css.includes('#'+fg));
    assert.ok((luminance(fg)+.05)/(luminance('32353a')+.05)>=4.5,fg);
  }
});

test('statistics default frame is fixed and only collections scroll on normal desktop',()=>{
  const base='../src/components/schachTreff/schachspur/';
  const source=readFileSync(new URL(base+'Pulse.tsx',import.meta.url),'utf8');
  const css=readFileSync(new URL(base+'pulse.css',import.meta.url),'utf8');
  assert.match(css,/dialog\.pulse\{[^}]*height:min\(840px,calc\(100dvh - 48px\)\);[^}]*scrollbar-gutter:stable/);
  assert.match(css,/dialog\.pulse\[open\]\{display:flex;flex-direction:column\}/);
  assert.match(css,/\.pulse>header,\.pulse>\.schachspur-stats,\.pulse>p,\.pulse>\.pulse-tabs\{flex:none\}/);
  assert.match(css,/\.pulse>\.pulse-content,\.pulse>\.schachspur-history\{[^}]*overflow:auto;scrollbar-gutter:stable/);
  assert.match(source,/useState\(\(\)=>isDemo\?'demo':''\)/);
  assert.match(source,/function switchTab\(i:number\)\{[^}]*scrollTo\(\{top:0\}\)/);
});

test('explicit QA demo query follows only the two desktop chat routes',()=>{
  const active=isPulseDemo(...args);
  assert.equal(pulseChatDestination('/world-chat','/chat',active),'/chat?pulse-demo=1');
  assert.equal(pulseChatDestination('/chat','/world-chat',active),'/world-chat?pulse-demo=1');
  assert.equal(pulseChatDestination('/chat','/chat',active),'/chat?pulse-demo=1');
  for(const [from,to] of [['/chat','/home'],['/home','/chat'],['/world-chat','/settings'],['/chat','/chat/private']])
    assert.equal(pulseChatDestination(from,to,active),to);
  for(const search of ['','?pulse-demo=0','?pulse-demo=2']){
    const fresh=[...args];fresh[4]=search;
    assert.equal(pulseChatDestination('/world-chat','/chat',isPulseDemo(...fresh)),'/chat');
  }
  const prod=[...args];prod[3]='chessaz.de';
  assert.equal(pulseChatDestination('/world-chat','/chat',isPulseDemo(...prod)),'/chat');
  const layout=readFileSync(new URL('../src/components/Layout.tsx',import.meta.url),'utf8');
  assert.match(layout,/const pulseReview = desktop && pulseDemo\(\)/);
  assert.match(layout,/<NavItem to="\/chat" [^\n]* pulseReview=\{pulseReview\}/);
  assert.match(layout,/<NavItem to="\/world-chat" [^\n]* pulseReview=\{pulseReview\}/);
  assert.match(layout,/pulseChatDestination\(pathname, to, pulseReview\)/);
});
