import { PrefsBar } from '../components/PrefsBar';
import { RulesContent } from '../components/Rules';
import { useT } from '../i18n';
import { navigate } from '../router';

export function RulesPage() {
  const t = useT();
  return (
    <main className="page">
      <PrefsBar />
      <div className="column wide">
        <section className="plaque stack">
          <h1 className="title">{t('rules.title')}</h1>
          <RulesContent />
          <button type="button" className="btn block" onClick={() => navigate('/')}>
            {t('common.home')}
          </button>
        </section>
      </div>
    </main>
  );
}
