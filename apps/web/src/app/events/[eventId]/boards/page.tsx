'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useParams } from 'next/navigation';
import { ExternalLink, Monitor } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { teamIdentity } from '@/components/command/team-displays';
import { useTeamDisplays } from '@/hooks/useTeamDisplays';
import { usePreferences } from '@/contexts/PreferencesContext';

const BOARDS_COPY: Record<
  string,
  { title: string; aria: string; intro: string; sharedDisplay: string; loading: string; noTeam: string }
> = {
  cs: {
    title: 'Týmové obrazovky',
    aria: 'Dostupné obrazovky',
    intro: 'Vyberte informační obrazovku pro své pracoviště. Zobrazení se řídí vašimi oprávněními.',
    sharedDisplay: 'Společná operační obrazovka',
    loading: 'Načítám týmy…',
    noTeam: 'Nemáte přidělený tým.',
  },
  en: {
    title: 'Team displays',
    aria: 'Available displays',
    intro: 'Select an information display for your workspace. Displays follow your access permissions.',
    sharedDisplay: 'Shared operational display',
    loading: 'Loading teams…',
    noTeam: 'No team assigned.',
  },
  de: {
    title: 'Teamanzeigen',
    aria: 'Verfügbare Anzeigen',
    intro: 'Wählen Sie eine Informationsanzeige für Ihren Arbeitsbereich entsprechend Ihren Berechtigungen.',
    sharedDisplay: 'Gemeinsame Lageanzeige',
    loading: 'Teams werden geladen…',
    noTeam: 'Kein Team zugewiesen.',
  },
  pl: {
    title: 'Ekrany zespołowe',
    aria: 'Dostępne ekrany',
    intro: 'Wybierz ekran informacyjny dla swojego stanowiska zgodnie z posiadanymi uprawnieniami.',
    sharedDisplay: 'Wspólny ekran operacyjny',
    loading: 'Ładowanie zespołów…',
    noTeam: 'Brak przypisanego zespołu.',
  },
};

export default function TeamDisplaysPage() {
  const { viewAs } = useAuth();
  const { eventId } = useParams<{ eventId: string }>();
  const result = useTeamDisplays(eventId);
  const { locale } = usePreferences();
  const copy = BOARDS_COPY[locale] ?? BOARDS_COPY.en!;

  return (
    <AppShell title={copy.title}>
      <section className={`display-directory ${workStyles.directory}`} aria-label={copy.aria}>
        <p className={workStyles.directoryIntro}>{copy.intro}</p>
        {result && !result.error && (
          <Link
            target={viewAs ? undefined : '_blank'}
            rel="noopener"
            href={`/events/${eventId}/command/wallboard`}
          >
            <span className="team-code">
              <Monitor size={16} />
              CCT
            </span>
            <strong>{copy.sharedDisplay}</strong>
            <ExternalLink size={16} />
          </Link>
        )}
        {result?.teams.map((team) => {
          const [code, color] = teamIdentity(team);
          return (
            <Link
              target={viewAs ? undefined : '_blank'}
              rel="noopener"
              key={team.id}
              href={`/events/${eventId}/boards/${team.id}`}
            >
              <span className="team-code" style={{ borderColor: color }}>
                <Monitor size={16} />
                {code}
              </span>
              <strong>{team.name}</strong>
              <ExternalLink size={16} />
            </Link>
          );
        })}
        {!result ? (
          <p>{copy.loading}</p>
        ) : result.error ? (
          <p role="alert">{result.error}</p>
        ) : (
          !result.teams.length && <p>{copy.noTeam}</p>
        )}
      </section>
    </AppShell>
  );
}
