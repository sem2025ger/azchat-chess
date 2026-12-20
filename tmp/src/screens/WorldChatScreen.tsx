import { useDesktop } from '../components/schachTreff/useDesktop';
import { MobileV2Viewport } from './ChessAZCommunityScreen';
import SchachTreffDesktop from './SchachTreffDesktop';

export default function WorldChatScreen() {
  const desktop = useDesktop();
  const chat = <SchachTreffDesktop worldChat hideRooms={!desktop} />;
  return desktop ? chat : <MobileV2Viewport>{chat}</MobileV2Viewport>;
}
