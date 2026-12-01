import type { ScenarioInjectResponse } from '@cyris/contracts';

export type Translate = (czech: string, english: string) => string;
export const inCzech: Translate = (czech) => czech;
export const inEnglish: Translate = (_, english) => english;

export type RunSheetLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveRunSheetLocale(locale: string | undefined): RunSheetLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

const terms: Record<string, [string, string, string, string]> = {
  DRAFT: ['Koncept', 'Draft', 'Entwurf', 'Szkic'],
  READY: ['Připraveno', 'Ready', 'Bereit', 'Gotowe'],
  RELEASED: ['Vydáno', 'Released', 'Freigegeben', 'Wydane'],
  BLOCKED: ['Čeká na splnění podmínek', 'Waiting on requirements', 'Wartet auf Bedingungen', 'Oczekuje na warunki'],
  SCHEDULED: ['Naplánováno', 'Scheduled', 'Geplant', 'Zaplanowane'],
  CANCELLED: ['Zrušeno', 'Cancelled', 'Abgebrochen', 'Anulowane'],
  PLANNED: ['Plánovaná', 'Planned', 'Geplant', 'Zaplanowana'],
  ACTIVE: ['Probíhá', 'Active', 'Aktiv', 'Aktywna'],
  COMPLETED: ['Dokončeno', 'Completed', 'Abgeschlossen', 'Zakończona'],
  LOW: ['Nízká', 'Low', 'Niedrig', 'Niski'],
  NORMAL: ['Běžná', 'Normal', 'Normal', 'Zwykły'],
  HIGH: ['Vysoká', 'High', 'Hoch', 'Wysoki'],
  CRITICAL: ['Kritická', 'Critical', 'Kritisch', 'Krytyczny'],
  MANUAL: ['Ručně', 'Manual', 'Manuell', 'Ręcznie'],
  SCHEDULED_TIME: ['Ve scénářovém čase', 'At a scenario time', 'Zur Szenariozeit', 'O czasie scenariusza'],
  CONDITION: ['Po splnění podmínky', 'On condition', 'Nach Bedingung', 'Po spełnieniu warunku'],
  EXTERNAL: ['Vnější podnět', 'External trigger', 'Externer Auslöser', 'Bodziec zewnętrzny'],
  MANUAL_CONFIRMATION: ['Potvrdí režie', 'Controller confirms', 'Leitung bestätigt', 'Potwierdza kierownictwo'],
  AUTO_RELEASE: ['Automaticky', 'Automatic release', 'Automatische Freigabe', 'Automatyczne wydanie'],
  ALL: ['Všechny', 'All', 'Alle', 'Wszystkie'],
  ANY: ['Alespoň jedna', 'Any', 'Mindestens eine', 'Dowolny'],
  EVENT: ['Celá operace', 'Whole operation', 'Gesamter Einsatz', 'Cała operacja'],
  UNIT: ['Jednotka', 'Unit', 'Einheit', 'Jednostka'],
  USER: ['Účastník', 'Participant', 'Teilnehmer', 'Uczestnik'],
  RESTRICTED: ['Omezený přístup', 'Restricted', 'Eingeschränkt', 'Ograniczony'],
  PUBLIC: ['Veřejné', 'Public', 'Öffentlich', 'Publiczny'],
  SCENARIO: ['Scénář', 'Scenario', 'Szenario', 'Scenariusz'],
  INJECT_RELEASED: ['Vydání jiného vstupu', 'Another inject released', 'Freigabe einer anderen Einspielung', 'Wydanie innego zdarzenia'],
  ACTIVITY_OCCURRED: ['Událost na časové ose', 'Timeline activity', 'Ereignis im Verlauf', 'Zdarzenie na osi czasu'],
  CASE_STATUS: ['Stav případu', 'Case status', 'Fallstatus', 'Status sprawy'],
  INCIDENT_STATUS: ['Stav incidentu', 'Incident status', 'Vorfallsstatus', 'Status incydentu'],
  EVIDENCE_STATUS: ['Stav důkazu', 'Evidence status', 'Beweisstatus', 'Status dowodu'],
  LAB_STATUS: ['Stav rozboru', 'Lab status', 'Laborstatus', 'Status analizy'],
  TASK_STATUS: ['Stav úkolu', 'Task status', 'Aufgabenstatus', 'Status zadania'],
  RECOVERY_OBJECTIVE_STATUS: ['Stav cíle obnovy', 'Recovery objective status', 'Status Wiederherstellungsziel', 'Status celu odtwarzania'],
  OPEN: ['Otevřeno', 'Open', 'Offen', 'Otwarte'],
  ACKNOWLEDGED: ['Převzato', 'Acknowledged', 'Bestätigt', 'Potwierdzone'],
  IN_PROGRESS: ['Probíhá', 'In progress', 'In Bearbeitung', 'W toku'],
  PUBLISHED: ['Zveřejněno', 'Published', 'Veröffentlicht', 'Opublikowane'],
  APPROVED: ['Schváleno', 'Approved', 'Genehmigt', 'Zatwierdzone'],
  REJECTED: ['Zamítnuto', 'Rejected', 'Abgelehnt', 'Odrzucone'],
  RESTORED: ['Obnoveno', 'Restored', 'Wiederhergestellt', 'Przywrócone'],
  DELIVER_BRIEFING: ['Doručit briefing', 'Deliver briefing', 'Briefing zustellen', 'Dostarcz odprawę'],
  CREATE_INCIDENT: ['Vytvořit incident', 'Create incident', 'Vorfall anlegen', 'Utwórz incydent'],
  GRANT_RESOURCE_ACCESS: ['Přidělit přístup k záznamu', 'Grant access to a record', 'Zugriff auf Datensatz gewähren', 'Przyznaj dostęp do rekordu'],
  CHANGE_RESOURCE_VISIBILITY: ['Změnit viditelnost záznamu', 'Change record visibility', 'Sichtbarkeit eines Datensatzes ändern', 'Zmień widoczność rekordu'],
};

const LOCALE_IDX: Record<RunSheetLocale, number> = { cs: 0, en: 1, de: 2, pl: 3 };

export function term(value: string, tr: Translate, locale?: string): string {
  const labels = terms[value];
  if (!labels) {
    return value
      .replace(/[_-]+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  }
  if (locale === 'de' || locale === 'pl' || locale === 'cs' || locale === 'en') {
    return labels[LOCALE_IDX[locale]];
  }
  return tr(labels[0], labels[1]);
}

export function audience(inject: ScenarioInjectResponse, tr: Translate, locale?: string) {
  if (inject.status === 'DRAFT' && !inject.targets.length) {
    if (locale === 'de') return 'Empfänger nicht festgelegt';
    if (locale === 'pl') return 'Nie wybrano odbiorców';
    return tr('Příjemci nejsou určeni', 'Audience not selected');
  }
  return inject.targets.length
    ? inject.targets
        .map((target) => {
          if (target.targetType === 'UNIT') return target.unitName || target.targetUnitId || term('UNIT', tr, locale);
          if (target.targetType === 'USER') return target.userFullName || target.targetUserId || term('USER', tr, locale);
          return term('EVENT', tr, locale);
        })
        .join(', ')
    : term('EVENT', tr, locale);
}

export function canReleaseNow(inject: ScenarioInjectResponse) {
  return inject.status === 'READY' || (inject.status === 'SCHEDULED' && inject.isDue === true);
}

// Native date/time inputs use the operator's browser time zone.
export function localInput(iso?: string | null) {
  if (!iso) return '';
  const instant = new Date(iso);
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
