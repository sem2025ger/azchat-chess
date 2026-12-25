import test from 'node:test';
import { checkSectionLayouts } from './sectionsLayout.browser.mjs';

test('desktop Home move buttons sit 10 px under the playing field, 2 px into the board frame',{timeout:90000},async()=>{
 const measurements=await checkSectionLayouts({homeControlsOnly:true,captureRoot:process.env.SECTIONS_CAPTURE});
 console.log('HOME_DESKTOP_CONTROLS '+JSON.stringify(measurements));
});
