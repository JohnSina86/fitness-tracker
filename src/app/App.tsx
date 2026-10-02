import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createHashRouter, Navigate, Outlet, RouterProvider, useNavigate } from 'react-router';
import { DbProvider, useDb } from './db';
import { useProfile, useProfileStore } from './profileStore';
import { Shell } from './Shell';
import { CheckinScreen } from '@/features/checkin/CheckinScreen';
import { ExerciseLibraryScreen } from '@/features/exercises/ExerciseLibraryScreen';
import { HelpScreen } from '@/features/help/HelpScreen';
import { HomeScreen } from '@/features/home/HomeScreen';
import { Tutorial } from '@/features/tutorial/Tutorial';
import { WorkoutScreen } from '@/features/workouts/WorkoutScreen';
import { WorkoutsScreen } from '@/features/workouts/WorkoutsScreen';
import { listenForTaps, reconcileNotifications } from '@/platform/notifications';
import { OnboardingScreen } from '@/features/onboarding/OnboardingScreen';
import { ReportScreen } from '@/features/report/ReportScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { TrendsScreen } from '@/features/trends/TrendsScreen';

/** Loads the profile once the DB is ready; routes to onboarding when there is none. */
function ProfileGate() {
  const db = useDb();
  const { t } = useTranslation();
  const loaded = useProfileStore((s) => s.loaded);
  const load = useProfileStore((s) => s.load);
  useEffect(() => {
    void load(db);
  }, [db, load]);
  if (!loaded) return <div className="screen"><p>{t('common.loading')}</p></div>;
  return <Outlet />;
}

/** Keeps the reminder schedule fresh: on load, on resume, and whenever the relevant profile fields change. */
function NotificationSync() {
  const db = useDb();
  const navigate = useNavigate();
  const profile = useProfile();
  const key = `${profile.notifyEnabled}|${profile.notifyTime}|${profile.language}|${profile.reportCalendar}`;
  useEffect(() => {
    void reconcileNotifications(db, profile);
    const onVisible = () => document.visibilityState === 'visible' && void reconcileNotifications(db, profile);
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key]);
  useEffect(() => listenForTaps((route) => navigate(route)), [navigate]);
  return null;
}

function RequireProfile() {
  const profile = useProfileStore((s) => s.profile);
  const [replay, setReplay] = useState(false);
  useEffect(() => {
    const on = () => setReplay(true);
    window.addEventListener('ft:replay-tutorial', on);
    return () => window.removeEventListener('ft:replay-tutorial', on);
  }, []);
  if (!profile) return <Navigate to="/onboarding" replace />;
  const showTutorial = !profile.tutorialSeen || replay;
  return (
    <>
      <NotificationSync />
      <Shell />
      {showTutorial && <Tutorial onDone={() => setReplay(false)} />}
    </>
  );
}

function OnboardingRoute() {
  const profile = useProfileStore((s) => s.profile);
  return profile ? <Navigate to="/" replace /> : <OnboardingScreen />;
}

const Placeholder = ({ name }: { name: string }) => <div className="screen"><h1>{name}</h1></div>;

const router = createHashRouter([
  {
    element: (
      <DbProvider>
        <ProfileGate />
      </DbProvider>
    ),
    children: [
      { path: '/onboarding', element: <OnboardingRoute /> },
      {
        element: <RequireProfile />,
        children: [
          { path: '/', element: <HomeScreen /> },
          { path: '/checkin', element: <CheckinScreen /> },
          { path: '/workouts', element: <WorkoutsScreen /> },
          { path: '/workouts/:id', element: <WorkoutScreen /> },
          { path: '/exercises', element: <ExerciseLibraryScreen /> },
          { path: '/trends', element: <TrendsScreen /> },
          { path: '/report', element: <ReportScreen /> },
          { path: '/settings', element: <SettingsScreen /> },
          { path: '/help', element: <HelpScreen /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
