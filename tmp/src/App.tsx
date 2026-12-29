import { mobileTab } from './mobileTab';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import Layout from './components/Layout';
import { TournamentOnlineBanner } from './components/teamTournaments/TournamentOnlineViews';
import MaintenancePage from './components/MaintenancePage';
const ClubInviteScreen = lazy(() => import('./screens/ClubInviteScreen'));
import { routeLoaders } from './routeLoaders';
import { legalOperator } from './legal/operator';
const LegalScreen = lazy(() => import('./screens/LegalScreen'));
const DeleteAccountScreen = lazy(() => import('./screens/DeleteAccountScreen'));
import { useDesktop } from './components/schachTreff/useDesktop';

// Lazy-loaded Screens for code-splitting and fast initial load
const HomeScreen = mobileTab(routeLoaders.home, true);
const PlayRoute = mobileTab(routeLoaders.play);
const GameRoute = mobileTab(routeLoaders.game);
const ChatScreen = mobileTab(routeLoaders.chat, true);
const WorldChatScreen = mobileTab(routeLoaders.worldChat, true);
const ProfileScreen = mobileTab(routeLoaders.profile, true);
const SettingsScreen = mobileTab(routeLoaders.settings, true);
const UpdatePasswordScreen = lazy(routeLoaders.updatePassword);
const ClubsNRWScreen = lazy(routeLoaders.clubsNrw);
const RegionOverview = mobileTab(routeLoaders.regionNw, true);
const SpieltagScreen = mobileTab(routeLoaders.spieltag, true);
const VorbereitungScreen = lazy(routeLoaders.vorbereitung);
const SpielerScreen = lazy(routeLoaders.spieler);
const PuzzlesScreen = import.meta.env.VITE_PUZZLES === 'true'
  ? lazy(() => import('./screens/PuzzlesScreen')) : null;
function DesktopPuzzles() {
  return useDesktop() && PuzzlesScreen ? <PuzzlesScreen /> : <Navigate to="/home" replace />;
}

// Keep the public maintenance gate active for production until separately authorized.
function App() {
  // A full production hold: no application route (including password recovery)
  // renders while maintenance mode is enabled on either desktop or mobile.
  if (import.meta.env.VITE_MAINTENANCE_MODE === 'true') {
    // Only the operator's legal pages stay reachable; they need no sign-in and no server.
    if (!legalOperator || !/^\/(impressum|datenschutz)\/?$/.test(window.location.pathname)) return <MaintenancePage />;
    return <LanguageProvider><BrowserRouter><Suspense fallback={null}><Routes>
      <Route path="/impressum" element={<LegalScreen page="impressum" />} />
      <Route path="/datenschutz" element={<LegalScreen page="datenschutz" />} />
    </Routes></Suspense></BrowserRouter></LanguageProvider>;
  }

  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <SocketProvider>
            <BrowserRouter>
                {import.meta.env.VITE_TEAM_TOURNAMENTS_ONLINE_PLAY === 'true' && <TournamentOnlineBanner />}
                <Routes>
                  <Route path="/" element={<Layout />}>
                    <Route index element={<HomeScreen />} />
                    <Route path="home" element={<HomeScreen />} />
                    <Route path="play" element={<PlayRoute />} />
                    <Route path="game" element={<GameRoute />} />
                    {import.meta.env.VITE_PUZZLES === 'true' && <Route path="puzzles" element={<DesktopPuzzles />} />}
                    <Route path="chat" element={<ChatScreen />} />
                    <Route path="world-chat" element={import.meta.env.VITE_WORLD_CHAT_ENABLED === 'true' ? <WorldChatScreen /> : <Navigate to="/home" replace />} />
                    <Route path="schach-treff/einladung/:token" element={<ClubInviteScreen />} />
                    <Route path="profile" element={<ProfileScreen />} />
                    <Route path="settings" element={<SettingsScreen />} />
                    {import.meta.env.VITE_ACCOUNT_DELETION_ENABLED === 'true' && <Route path="konto-loeschen" element={<DeleteAccountScreen />} />}
                    {legalOperator && <Route path="impressum" element={<LegalScreen page="impressum" />} />}
                    {legalOperator && <Route path="datenschutz" element={<LegalScreen page="datenschutz" />} />}
                    {import.meta.env.VITE_SPIELER_V1_ENABLED === 'true' && <Route path="spieler" element={<SpielerScreen />} />}
                    <Route path="update-password" element={<UpdatePasswordScreen />} />
                    {(import.meta.env.VITE_SPIELTAG_ENABLED === 'true' || import.meta.env.VITE_TEAM_TOURNAMENTS_ENABLED === 'true') && <Route path="spieltag" element={<SpieltagScreen />} />}
                    {import.meta.env.VITE_VORBEREITUNG_ENABLED === 'true' && <Route path="vorbereitung" element={<VorbereitungScreen />} />}
                    {import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && <Route path="region/:regionId" element={<RegionOverview />} />}
                    {import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && <Route path="region/:regionId/:section" element={<RegionOverview />} />}
                    {import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && <Route path="clubs-nrw" element={<ClubsNRWScreen />} />}
                    {import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && <Route path="clubs-nrw/:slug" element={<ClubsNRWScreen />} />}
                  </Route>
                  <Route path="*" element={<Navigate to="/home" replace />} />
                </Routes>
            </BrowserRouter>
          </SocketProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
