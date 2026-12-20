import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';

test('production layout trace is inert even for a trace URL', async () => {
  const result = await build({
    configFile:false, envFile:false, logLevel:'silent',
    define: {
      'import.meta.env.VITE_VERCEL_ENV':'"production"',
      'import.meta.env.VITE_QA_PREVIEW':'"false"',
    },
    build:{write:false,lib:{entry:'src/components/schachTreff/layoutTrace.ts',formats:['es']}},
  });
  const {code} = [result].flat()[0].output[0];
  assert.doesNotMatch(code,/Copy trace|PerformanceObserver|clipboard/);
  const module = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  assert.equal(module.startLayoutTrace(),undefined);
});
