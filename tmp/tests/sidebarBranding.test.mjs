import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const layout = readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

test('desktop rail is 224px with matching override and compact internal spacing', () => {
  assert.match(layout, /hidden md:flex w-20 xl:w-\[224px\]/);
  assert.match(css, /#root aside \{width:240px;min-width:240px;max-width:240px;\}/);
  assert.match(css, /#root aside\[data-site-sidebar\] \{width:224px;min-width:224px;max-width:224px;\}/);
  assert.match(layout, /<aside data-site-sidebar=""/);
  assert.match(layout, /xl:justify-start px-2 xl:px-4 border-b/);
  assert.match(layout, /<nav className="px-3 xl:px-4 pt-10/);
  assert.match(layout, /<div className="p-2 xl:p-4 space-y-3 border-t/);
  assert.match(layout, /site-nav-copy ml-3 hidden xl:flex/);
  // The language chooser now renders the shared languageOptions list (team-tournament base).
  assert.match(layout, /languageOptions\.map\(\(\{ id: lang, name \}\) =>/);
});

test('wordmark spells Chessaz.de with desktop-only tighter punctuation and subtly enlarged Ch', () => {
  assert.match(layout, /aria-label="Chessaz\.de"/);
  assert.match(layout, /sidebar-brand-silver"><span className="xl:text-\[1\.08em\]">Ch<\/span>essaz<span className="xl:text-\[0\.8em\]">\.<\/span><\/span>/);
  assert.match(layout, /sidebar-brand-de inline-block xl:text-\[1\.06em\] xl:-ml-px">de<\/span>/);
  assert.match(css, /\.sidebar-brand-silver\s*\{/);
  assert.match(css, /\.sidebar-brand-de\s*\{/);
});

test('king uses approved 28x56 dimensions with tighter horizontal spacing and unchanged vertical offset and decorative sheen', () => {
  assert.match(layout, /h-\[56px\] w-\[28px\] shrink-0 -translate-x-\[5px\] -translate-y-\[6px\]/);
  assert.match(layout, /src="\/brand\/sidebar-king\.svg"[^\n]*width="28" height="56"/);
  assert.match(layout, /sidebar-king-sheen pointer-events-none absolute inset-0/);
  assert.match(css, /\.sidebar-king-sheen\s*\{/);
  assert.match(css, /mask: url\('\/brand\/sidebar-king\.svg'\)/);
  assert.match(css, /animation: sidebarKingSoftSheen 9s ease-in-out infinite;/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*?\.sidebar-king-sheen \{ animation: none;/);
});

test('flag globe capsule trims both flags and padding without scaling the globe',()=>{
  assert.match(layout,/xl:origin-center xl:scale-\[0\.96\]/);
  assert.match(layout,/<SidebarGermanyFlag \/>[\s\S]*?<NightEarthGlobe \/>[\s\S]*?<SidebarAzerbaijanFlag \/>/);
  assert.equal((layout.match(/className="w-\[39px\] h-\[26px\]/g)||[]).length,2);
  assert.equal((layout.match(/width="39"\s+height="26"/g)||[]).length,2);
  assert.match(layout,/gap-\[9px\] w-fit xl:ml-\[12px\] min-h-\[58px\] xl:-translate-x-\[2px\] xl:origin-center xl:scale-\[0\.96\] px-\[9px\] py-\[6px\]/);
  assert.match(layout,/className="relative flex h-\[54px\] w-\[54px\]/);
});

const home = readFileSync(new URL('../src/screens/HomeScreen.tsx', import.meta.url), 'utf8');
test('Home Arena retains silver words and uses 6px dark bronze and graphite diamond separators', () => {
  assert.match(home, /\.home-unified-slogan-word\s*\{\s*background: linear-gradient\(180deg, #f4f6f8 0%, #cfd5db 50%, #9aa3ac 100%\)/);
  assert.match(home, /\.home-unified-slogan-diamond\s*\{\s*display: inline-block;\s*width: 6px;\s*height: 6px;\s*flex: 0 0 6px;\s*transform: rotate\(45deg\);\s*background: linear-gradient\(135deg, #a07d4b, #7d6743 46%, #5f6266 54%, #45484c\);/);
});


test('ordinary inactive desktop sidebar labels are matte silver, excluding active, hovered and metallic labels', () => {
  assert.ok(css.includes('@media(min-width:1280px){\n aside .site-nav-link.sidebar-item:not(.sidebar-item-active):not(:hover) .site-nav-label:not(.site-nav-label--bronze){color:#B8B8B8;}\n}'));
  assert.equal((layout.match(/bronzeLabel\s*\/>/g)||[]).length,2);
  assert.match(css, /\.site-nav-label--bronze\s*\{[^}]*background-image:linear-gradient/);
});
