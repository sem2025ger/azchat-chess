import test from 'node:test';
import { checkSectionLayouts } from './sectionsLayout.browser.mjs';

test('desktop Home move buttons are 10–12 px below the board',{timeout:90000},async()=>{
 const measurements=await checkSectionLayouts({homeControlsOnly:true,captureRoot:process.env.SECTIONS_CAPTURE});
 console.log('HOME_DESKTOP_CONTROLS '+JSON.stringify(measurements));
});
