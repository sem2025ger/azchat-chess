// A document-level opt-in survives SPA links that drop the query on Home/club navigation.
const qa = import.meta.env.VITE_QA_PREVIEW === 'true' ||
  (import.meta.env.VITE_VERCEL_ENV === 'preview' &&
    /^chessaz-preview-workspace(?:-[a-z0-9-]+-semov20207-3068s-projects)?\.vercel\.app$/.test(location.hostname));
const enabled = qa && new URLSearchParams(location.search).get('layoutTrace') === '1';

type EventName = 'snapshotPaint' | 'membershipResponse' | 'freshFeedRender' | 'presenceSync';
type Shift = PerformanceEntry & { value: number; sources?: {node?: Node}[] };

function selector(node?: Node) {
  const element = node instanceof Element ? node : node?.parentElement;
  if (!element) return '*';
  // Never include ids, attributes, URLs, text, or arbitrary class names.
  return element.localName + [...element.classList].filter(c => /^st2?-[a-z-]+$/.test(c)).map(c => '.' + c).join('');
}

export function startLayoutTrace() {
  if (!enabled) return;
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const events: Partial<Record<EventName, number>> = {};
  const frames: (number | null)[][] = [];
  const shifts: [number, number, string[]][] = [];
  const trace = {
    viewport: [innerWidth, innerHeight, devicePixelRatio],
    columns: ['ms','x','y','width','height','clientHeight','scrollTop','.st-mobile-online','.st-chat-header',
      '.st-pin','.st-mobile-feed-position-jump','.st-composer','.st2-reaction-row','loadedPieces','fontsLoaded','visualHeight'],
    events, frames, shifts,
  };
  const button = document.createElement('button');
  button.textContent = 'Copy trace';
  button.style.cssText = 'position:fixed;right:6px;top:15%;z-index:2147483647;background:#222;color:white;padding:6px;font-size:12px;border-radius:6px';
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(trace));
      button.textContent = 'Copied';
    } catch { button.textContent = 'Retry copy'; }
  };
  document.body.append(button);
  function collect(entries: PerformanceEntry[]) {
    for (const entry of entries as Shift[]) {
      if (entry.startTime >= start && entry.startTime <= start + 4000)
        shifts.push([Math.round(entry.startTime-start),entry.value,entry.sources?.map(s => selector(s.node)) ?? []]);
    }
  }
  const observer = new PerformanceObserver(list => collect(list.getEntries()));
  if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) observer.observe({type:'layout-shift'});
  let id: number;
  function stop() {
    cancelAnimationFrame(id);
    collect(observer.takeRecords());
    observer.disconnect();
  }
  function sample() {
    const feed = document.querySelector('.st-messages');
    const boards = feed?.querySelectorAll('.st2-position .st2-board');
    const board = boards?.[boards.length-1];
    const rect = board?.getBoundingClientRect();
    const tail = board?.closest('.st-message')?.querySelector('.st2-reaction-row');
    const height = (node?: Element | null) => node?.getBoundingClientRect().height ?? null;
    frames.push([elapsed(),rect?.x ?? null,rect?.y ?? null,rect?.width ?? null,rect?.height ?? null,
      feed?.clientHeight ?? null,feed?.scrollTop ?? null,
      ...trace.columns.slice(7,12).map(css => height(document.querySelector(css))),height(tail),
      board ? [...board.querySelectorAll('img')].filter(img=>img.naturalWidth).length : null,
      Number(document.fonts.status==='loaded'),window.visualViewport?.height ?? null]);
    if (elapsed()<4000) id = requestAnimationFrame(sample);
    else stop();
  }
  id = requestAnimationFrame(sample);
  return {
    mark(name: EventName) {
      if (elapsed()<=4000) events[name] ??= elapsed();
    },
    dispose() { stop(); button.remove(); },
  };
}
