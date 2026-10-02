import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';

const TABS = [
  { to: '/', key: 'nav.home' },
  { to: '/checkin', key: 'nav.checkin' },
  { to: '/workouts', key: 'nav.workouts' },
  { to: '/trends', key: 'nav.trends' },
  { to: '/report', key: 'nav.report' },
  { to: '/settings', key: 'nav.settings' },
] as const;

export function Shell() {
  const { t } = useTranslation();
  return (
    <>
      <main>
        <Outlet />
      </main>
      <nav className="tabbar" aria-label={t('app.name')}>
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.to === '/'}>
            {t(tab.key)}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
