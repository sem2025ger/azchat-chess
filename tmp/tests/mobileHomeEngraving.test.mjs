import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,symlink,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {checkSectionLayouts} from './sectionsLayout.browser.mjs';

test('mobile Home engraved ornament, reduced motion and unchanged board/desktop',{timeout:180000},async()=>{
 const temp=await mkdtemp(join(tmpdir(),'chessaz-home-engraving-')),baseline=join(temp,'baseline');
 const captureRoot=join(process.env.SECTIONS_CAPTURE||temp,'mobile-home-engraving');
 await mkdir(captureRoot,{recursive:true});
 let added=false;
 try{
  execFileSync('git',['worktree','add','--detach',baseline,'d9ebc1989a296ee41b96169f25c1a944c0343a8b'],{stdio:'pipe'});added=true;
  await symlink(resolve('node_modules'),join(baseline,'tmp','node_modules'),'dir');
  assert.ok((await readFile(join(baseline,'tmp','public','brand','sidebar-king.svg'))).equals(await readFile(resolve('public/brand/sidebar-king.svg'))),'King artwork bytes changed');
  // Desktop screenshots are checked pixel-by-pixel by checkSectionLayouts, outside the two approved wordmark bounds.
  const before=await checkSectionLayouts({root:join(baseline,'tmp'),captureRoot,phase:'before',verify:false,homePolishOnly:true});
  const after=await checkSectionLayouts({captureRoot,homePolishOnly:true});
  for(const metric of after){
   const previous=before.find(m=>m.width===metric.width&&m.height===metric.height);
   assert.ok(previous);
   const detail=JSON.stringify({previous,metric});
   for(const key of ['boardWidth','boardHeight','dockTop'])
    assert.equal(metric[key],previous[key],key+' changed '+detail);
   for(const [newSize,oldSize] of [[parseFloat(metric.font),parseFloat(previous.font)],
    [metric.kingWidth,previous.kingWidth],[metric.kingHeight,previous.kingHeight]])
    assert.ok(Math.abs(newSize/oldSize-.90)<.005,'Brand scale '+detail);
   const boardShift=metric.boardTop-previous.boardTop;
   const navShift=metric.navTop-previous.navTop;
   assert.ok(Math.abs(boardShift-navShift)<.05,'Board and controls separated '+detail);
   assert.ok(metric.brandBottom<=metric.boardTop,'Brand overlaps board '+detail);
   if(metric.height>580){
    assert.ok(boardShift<0&&boardShift>=-20,'Board lift '+detail);
    assert.ok(metric.wordTop<previous.wordTop,'Wordmark lift '+detail);
    assert.ok(metric.ornamentTop>=0&&metric.distance>=14,'Ornament spacing '+detail);
   }
   if(previous.navBottom<=previous.dockTop+.05)
    assert.ok(metric.navBottom<=metric.dockTop+.05,'Controls collide with dock '+detail);
  }
  for(const size of ['768x1024','1440x900']){
   const a=await readFile(join(captureRoot,'before-home-'+size+'.png')),b=await readFile(join(captureRoot,'after-home-'+size+'.png'));
   assert.ok(a.equals(b),'Home '+size+' differs from baseline');
  }
  console.log('MOBILE_HOME_ENGRAVING_QA '+JSON.stringify({before,after}));
 }finally{
  if(added)execFileSync('git',['worktree','remove','--force',baseline],{stdio:'pipe'});
  await rm(temp,{recursive:true,force:true});
 }
});
