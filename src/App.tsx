import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { PositionMonitoring } from './pages/PositionMonitoring';
import { DeltaPositions } from './pages/reports/DeltaPositions';
import { MainReport } from './pages/reports/MainReport';
import { PositionReport } from './pages/reports/PositionReport';
import { ScenarioReport } from './pages/reports/ScenarioReport';
import { UnderlyingReport } from './pages/reports/UnderlyingReport';
import './components/report-grid/report-grid.css';

interface Screen {
  path: string;
  label: string;
  component: ComponentType;
}

/** The screens of the requirements workbook, in its sheet order. */
const SCREENS: Screen[] = [
  { path: 'main', label: 'Main Report', component: MainReport },
  { path: 'underlying', label: 'Underlying', component: UnderlyingReport },
  { path: 'ban', label: 'Ban Violations', component: PositionMonitoring },
  { path: 'positions', label: 'All Positions', component: PositionReport },
  { path: 'scenario', label: 'Scenario', component: ScenarioReport },
  // Sheet1 of the workbook: the option / delta report that is asked for in addition.
  { path: 'delta', label: 'Delta Positions', component: DeltaPositions },
];

const DEFAULT_PATH = 'main';
const THEME_KEY = 'hawkeye-theme';

const DENSITY_KEY = 'hawkeye-density';

type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

function currentDensity(): Density {
  return document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable';
}

/** index.html has already put the saved (or system) theme on <html>. */
function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function currentPath(): string {
  // "#/positions?username=X" is the positions screen; the part after "?" belongs to the screen.
  const path = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return SCREENS.some((screen) => screen.path === path) ? path : DEFAULT_PATH;
}

export default function App() {
  const [path, setPath] = useState(currentPath);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [density, setDensity] = useState<Density>(currentDensity);

  const toggleDensity = () => {
    const next: Density = density === 'compact' ? 'comfortable' : 'compact';
    document.documentElement.dataset.density = next;
    try {
      localStorage.setItem(DENSITY_KEY, next);
    } catch {
      // Storage blocked: the choice still applies until the page is closed.
    }
    setDensity(next);
  };

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage blocked: the choice still applies until the page is closed.
    }
    setTheme(next);
  };

  useEffect(() => {
    const handleHashChange = () => setPath(currentPath());
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const Active = SCREENS.find((screen) => screen.path === path)!.component;

  return (
    <div className="app">
      <nav className="app-nav" aria-label="Reports">
        <span className="app-nav__brand">Hawkeye</span>
        {SCREENS.map((screen) => (
          <a key={screen.path} href={`#/${screen.path}`} aria-current={screen.path === path ? 'page' : undefined}>
            {screen.label}
          </a>
        ))}
        <div className="app-nav__tools">
        <button
          type="button"
          className="app-nav__theme app-nav__density"
          onClick={toggleDensity}
          aria-pressed={density === 'compact'}
          title="Row height: compact shows more rows"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            {density === 'compact' ? (
              <path d="M2 3h10M2 7h10M2 11h10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            ) : (
              <path d="M2 2.5h10M2 5.5h10M2 8.5h10M2 11.5h10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            )}
          </svg>
          {density === 'compact' ? 'Comfortable' : 'Compact'}
        </button>
        <button type="button" className="app-nav__theme" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            {theme === 'dark' ? (
              <path d="M7 1v1.5M7 11.5V13M1 7h1.5M11.5 7H13M2.8 2.8l1 1M10.2 10.2l1 1M2.8 11.2l1-1M10.2 3.8l1-1M7 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            ) : (
              <path d="M11.5 8.6A5 5 0 0 1 5.4 2.5 5 5 0 1 0 11.5 8.6Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            )}
          </svg>
          {theme === 'dark' ? 'Light' : 'Dark'}
        </button>
        </div>
      </nav>
      <div className="app-page">
        <Active />
      </div>
    </div>
  );
}
