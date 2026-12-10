import { useEffect } from 'react';
import { PrefsBar } from './components/PrefsBar';
import { Toasts } from './components/Toasts';
import { useT } from './i18n';
import { usePrefs } from './prefs';
import { matchRoute, navigate, usePath } from './router';
import { Diag } from './screens/Diag';
import { Home } from './screens/Home';
import { RulesPage } from './screens/RulesPage';
import { TableScreen } from './screens/TableScreen';

function NotFound() {
  const t = useT();
  return (
    <main className="page">
      <PrefsBar />
      <div className="column">
        <section className="plaque stack center">
          <h1 className="title">{t('notFound.title')}</h1>
          <p className="muted">{t('notFound.body')}</p>
          <button type="button" className="btn block" onClick={() => navigate('/')}>
            {t('common.home')}
          </button>
        </section>
      </div>
    </main>
  );
}

export function App() {
  const route = matchRoute(usePath());
  const lang = usePrefs((state) => state.lang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  let screen;
  switch (route.name) {
    case 'home':
      screen = <Home />;
      break;
    case 'table':
      screen = <TableScreen key={route.code} code={route.code} />;
      break;
    case 'rules':
      screen = <RulesPage />;
      break;
    case 'diag':
      screen = <Diag />;
      break;
    default:
      screen = <NotFound />;
  }

  return (
    <div className="felt">
      {screen}
      <Toasts />
    </div>
  );
}
