import { createElement, lazy, useState, type ComponentType } from 'react';

type Screen = { default: ComponentType };
type Loader = () => Promise<Screen>;
const ready = new WeakMap<Loader, ComponentType>();

export function rememberTab(load: Loader, screen: Screen) {
  ready.set(load, screen.default);
}

// React.lazy suspends on first render even when its import has already resolved.
// Keep the selected component stable until the user actually leaves the tab.
export function mobileTab(load: Loader, desktopReady = false) {
  const LazyScreen = lazy(load);
  return function Tab() {
    // Cache only a component definition, never its mounted state or session data.
    const [Screen] = useState(() => desktopReady || window.matchMedia('(max-width: 767px)').matches
      ? ready.get(load) ?? LazyScreen : LazyScreen);
    return createElement(Screen);
  };
}

export function prioritizeTabs(queue: string[], current: string) {
  if (!window.matchMedia('(max-width: 767px)').matches) return;
  const day = import.meta.env.VITE_SPIELTAG_ENABLED === 'true' ||
    import.meta.env.VITE_TEAM_TOURNAMENTS_ENABLED === 'true';
  const tabs = ['/game', '/home', '/chat', day ? '/spieltag' : '/settings', '/profile']
    .filter(path => path !== (current === '/' ? '/home' : current));
  if (current === '/' || current === '/home') tabs.splice(1, 0, '/play');
  queue.splice(0, queue.length, ...tabs, ...queue.filter(path => !tabs.includes(path)));
}
