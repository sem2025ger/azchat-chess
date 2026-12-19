import { useSearchParams } from 'react-router-dom';
import { lazy, Suspense, useLayoutEffect } from 'react';
import PlayScreen from './PlayScreen';
import RouteLoadingFallback from '../components/RouteLoadingFallback';

const GameScreen = lazy(() => import('./GameScreen'));

export default function PlayRoute() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.mobilePlay = '';
    return () => { delete root.dataset.mobilePlay; };
  }, []);

  const [searchParams] = useSearchParams();
  const roomId = searchParams.get('roomId');

  if (roomId) {
    return <Suspense fallback={<RouteLoadingFallback />}><GameScreen mode="live" /></Suspense>;
  }

  return <PlayScreen />;
}
