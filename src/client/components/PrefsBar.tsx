import { useT } from '../i18n';
import { usePrefs, type Lang } from '../prefs';
import { SoundOffIcon, SoundOnIcon } from './icons';

const LANGS: { id: Lang; label: string; name: string }[] = [
  { id: 'en', label: 'EN', name: 'English' },
  { id: 'tr', label: 'TR', name: 'Türkçe' },
];

export function LanguageSwitch() {
  const lang = usePrefs((state) => state.lang);
  const setLang = usePrefs((state) => state.setLang);
  const t = useT();
  return (
    <div className="segmented" role="group" aria-label={t('menu.language')}>
      {LANGS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={lang === item.id ? 'on' : ''}
          aria-pressed={lang === item.id}
          aria-label={item.name}
          onClick={() => setLang(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function SoundToggle() {
  const sound = usePrefs((state) => state.sound);
  const setSound = usePrefs((state) => state.setSound);
  const t = useT();
  return (
    <button
      type="button"
      className="icon-btn"
      aria-pressed={sound}
      aria-label={`${t('menu.sound')}: ${sound ? t('menu.on') : t('menu.off')}`}
      onClick={() => setSound(!sound)}
    >
      {sound ? <SoundOnIcon /> : <SoundOffIcon />}
    </button>
  );
}

/** Language and sound, for the corner of a page. */
export function PrefsBar() {
  return (
    <div className="prefs-bar">
      <LanguageSwitch />
      <SoundToggle />
    </div>
  );
}
