import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,symlink,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {checkHomeLayoutPair} from './sectionsLayout.browser.mjs';

test('mobile Home refinement lifts brand and board without changing board geometry or desktop',{timeout:180000},async()=>{
 const temp=await mkdtemp(join(tmpdir(),'chessaz-home-engraving-')),baseline=join(temp,'baseline');
 const captureRoot=join(process.env.SECTIONS_CAPTURE||temp,'mobile-home-engraving');
 await mkdir(captureRoot,{recursive:true});
 const desktop=join(temp,'desktop'),desktopShots=join(captureRoot,'accepted-desktop');
 let added=false,desktopAdded=false;
 try{
  execFileSync('git',['worktree','add','--detach',baseline,'b86fbca53afb24acb586eff0ff7f9d79db3ed332'],{stdio:'pipe'});added=true;
  await symlink(resolve('node_modules'),join(baseline,'tmp','node_modules'),'dir');
  assert.ok((await readFile(join(baseline,'tmp','public','brand','sidebar-king.svg'))).equals(await readFile(resolve('public/brand/sidebar-king.svg'))),'King artwork bytes changed');
  const {before,after}=await checkHomeLayoutPair({baselineRoot:join(baseline,'tmp'),captureRoot,exactHomeBaseline:true});
  for(const metric of after){
   const previous=before.find(m=>m.width===metric.width&&m.height===metric.height);
   assert.ok(previous);
   const detail=JSON.stringify({previous,metric});
   for(const key of ['boardWidth','boardHeight','dockTop'])
    assert.equal(metric[key],previous[key],key+' changed '+detail);
   const compact=[[430,640],[430,701],[767,844]].some(([w,h])=>metric.width===w&&metric.height===h);
   const lift=metric.height>580&&!compact;
   for(const key of ['boardTop','navTop','navBottom'])
    assert.ok(Math.abs((previous[key]-metric[key])-(lift?14:0))<.05,key+' lift '+detail);
   assert.ok(Math.abs((previous.brandBottom-metric.brandBottom)-(lift?10:0))<.05,'Brand lift '+detail);
   assert.ok(Math.abs((metric.navTop-metric.boardBottom)-(previous.navTop-previous.boardBottom))<.05,'Board/control gap '+detail);
   if(metric.visible)
    assert.ok(Math.abs(previous.ornamentTop-metric.ornamentTop-(lift?10:0))<.05,'Ornament lift '+detail);
   for(const [newSize,oldSize] of [[parseFloat(metric.font),parseFloat(previous.font)],
    [metric.kingWidth,previous.kingWidth],[metric.kingHeight,previous.kingHeight]])
    assert.ok(Math.abs(newSize/oldSize-.91)<.005,'Brand scale '+detail);
   assert.ok(Math.abs(metric.dotFont/parseFloat(metric.font)-.69)<.005,'Dot scale '+detail);
   assert.ok(metric.brandBottom<=metric.boardTop,'Brand overlaps board '+detail);
   if(metric.visible)
    assert.ok(metric.ornamentTop>=Math.min(0,previous.ornamentTop)&&metric.distance>=14,'Ornament spacing '+detail);
   if(previous.navBottom<=previous.dockTop+.05)
    assert.ok(metric.navBottom<=metric.dockTop+.05,'Controls collide with dock '+detail);
  }
  // The tablet and mobile references predate the approved desktop-only redesign.
  execFileSync('git',['worktree','add','--detach',desktop,'cc72eecd568944183ecb3933562fc4a10b564d56'],{stdio:'pipe'});desktopAdded=true;
  await symlink(resolve('node_modules'),join(desktop,'tmp','node_modules'),'dir');
  await mkdir(desktopShots,{recursive:true});
  await checkHomeLayoutPair({baselineRoot:join(desktop,'tmp'),captureRoot:desktopShots,historicalHomeGap:false,desktopReferenceOnly:true});
  // Desktop is pixel-checked by checkHomeLayoutPair outside the approved button paint bounds.
  for(const size of ['768x1024']){
   const a=await readFile(join(size==='1440x900'?desktopShots:captureRoot,'before-home-'+size+'.png')),b=await readFile(join(size==='1440x900'?desktopShots:captureRoot,'after-home-'+size+'.png'));
   assert.ok(a.equals(b),'Home '+size+' differs from baseline');
  }
  console.log('MOBILE_HOME_ENGRAVING_QA '+JSON.stringify({before,after}));
 }finally{
  if(desktopAdded)execFileSync('git',['worktree','remove','--force',desktop],{stdio:'pipe'});
  if(added)execFileSync('git',['worktree','remove','--force',baseline],{stdio:'pipe'});
  await rm(temp,{recursive:true,force:true});
 }
});
