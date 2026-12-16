import type { MyWorkView } from '@cyris/contracts';

type WorkLocale = 'cs' | 'en' | 'de' | 'pl';

const copy: Record<MyWorkView, Record<WorkLocale, [string, string, string]>> = {
  personal: {
    cs: [
      'Moje práce',
      'Záznamy přidělené přímo vám. Otevřete položku a pokračujte dostupnou akcí.',
      'Nemáte žádnou přidělenou práci.',
    ],
    en: [
      'My work',
      'Records assigned directly to you. Open an item to see its available actions.',
      'No work assigned to you.',
    ],
    de: [
      'Meine Aufgaben',
      'Direkt Ihnen zugewiesene Datensätze. Öffnen Sie einen Eintrag für verfügbare Aktionen.',
      'Ihnen sind derzeit keine Aufgaben zugewiesen.',
    ],
    pl: [
      'Moja praca',
      'Zapisy przypisane bezpośrednio do Ciebie. Otwórz pozycję, aby wykonać dostępne działania.',
      'Brak przypisanych zadań.',
    ],
  },
  requested: {
    cs: [
      'Moje žádanky a výsledky',
      'Sledujte stav odeslaných žádanek a otevřete schválené výsledky.',
      'Nemáte žádné odeslané žádanky.',
    ],
    en: [
      'My requests and results',
      'Follow outgoing requests and open approved results.',
      'No outgoing requests.',
    ],
    de: [
      'Meine Anfragen & Ergebnisse',
      'Verfolgen Sie den Status gesendeter Anfragen und öffnen Sie freigegebene Ergebnisse.',
      'Keine gesendeten Anfragen.',
    ],
    pl: [
      'Moje zlecenia i wyniki',
      'Śledź status wysłanych zleceń i otwieraj zatwierdzone wyniki.',
      'Brak wysłanych zleceń.',
    ],
  },
  unit: {
    cs: [
      'Práce týmu',
      'Dostupné záznamy vybraného týmu; vlastní přístup závisí na oprávnění.',
      'Žádná dostupná práce pro tento tým.',
    ],
    en: [
      'Unit queue',
      'Accessible records for the selected team; your access depends on permissions.',
      'No accessible work for this team.',
    ],
    de: [
      'Team-Warteschlange',
      'Verfügbare Datensätze des gewählten Teams; der Zugriff richtet sich nach Ihren Rechten.',
      'Keine verfügbaren Aufgaben für dieses Team.',
    ],
    pl: [
      'Kolejka zespołu',
      'Dostępne zapisy wybranego zespołu; widoczność zależy od uprawnień.',
      'Brak dostępnych zadań dla tego zespołu.',
    ],
  },
  event: {
    cs: [
      'Přehled operace',
      'Operační záznamy, které smíte v rámci svého oprávnění zobrazit.',
      'Žádné dostupné záznamy operace.',
    ],
    en: [
      'Operation overview',
      'Operational records you are authorized to view.',
      'No accessible operational records.',
    ],
    de: [
      'Einsatzübersicht',
      'Operative Datensätze, die Sie im Rahmen Ihrer Berechtigung einsehen dürfen.',
      'Keine verfügbaren Einsatzdatensätze.',
    ],
    pl: [
      'Przegląd operacji',
      'Zapisy operacyjne dostępne w ramach Twoich uprawnień.',
      'Brak dostępnych zapisów operacji.',
    ],
  },
  approval: {
    cs: [
      'Ke schválení',
      'Dokončené protokoly, které smíte schválit.',
      'Žádné protokoly ke schválení.',
    ],
    en: [
      'Awaiting approval',
      'Completed reports you may approve.',
      'No reports awaiting approval.',
    ],
    de: [
      'Zur Freigabe',
      'Abgeschlossene Berichte, die Sie freigeben können.',
      'Keine Berichte zur Freigabe.',
    ],
    pl: [
      'Do zatwierdzenia',
      'Ukończone protokoły gotowe do zatwierdzenia.',
      'Brak protokołów do zatwierdzenia.',
    ],
  },
  completed: {
    cs: [
      'Dokončeno',
      'Vaše dokončené úkoly, schválené nebo odmítnuté výsledky a uzavřené případy.',
      'Zatím nemáte žádné dokončené záznamy.',
    ],
    en: [
      'Completed',
      'Your completed tasks, approved or rejected results, and finalized records.',
      'No completed records yet.',
    ],
    de: [
      'Abgeschlossen',
      'Ihre abgeschlossenen Aufgaben, freigegebenen Ergebnisse und geschlossenen Fälle.',
      'Noch keine abgeschlossenen Datensätze.',
    ],
    pl: [
      'Zakończone',
      'Twoje ukończone zadania, zatwierdzone wyniki i zamknięte sprawy.',
      'Brak ukończonych zapisów.',
    ],
  },
};

function resolveWorkLocale(csOrLocale: boolean | string): WorkLocale {
  if (typeof csOrLocale === 'boolean') return csOrLocale ? 'cs' : 'en';
  if (csOrLocale === 'cs' || csOrLocale === 'en' || csOrLocale === 'de' || csOrLocale === 'pl') {
    return csOrLocale;
  }
  return 'en';
}

export function workViewCopy(view: MyWorkView, csOrLocale: boolean | string) {
  const loc = resolveWorkLocale(csOrLocale);
  const [label, description, empty] = copy[view][loc];
  return { label, description, empty };
}
