'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Info, Plus, Search, Trash2, Users } from 'lucide-react';
import {
  AGENDA_TO_CAPABILITY_KEYS,
  CAPABILITY_CATALOG,
  EVENT_PERMISSION_SPECS,
  type EventPermissionScope,
  type MembershipResponse,
  type RoleResponse,
} from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';

type WizLocale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): WizLocale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const AGENDA_LABELS: Record<string, Record<WizLocale, string>> = {
  tasks: { cs: 'Úkoly', en: 'Tasks', de: 'Aufgaben', pl: 'Zadania' },
  investigation: { cs: 'Vyšetřování a případy', en: 'Investigation & cases', de: 'Ermittlung & Fälle', pl: 'Śledztwa i sprawy' },
  incident_operations: { cs: 'Incidenty', en: 'Incidents', de: 'Vorfälle', pl: 'Incydenty' },
  evidence: { cs: 'Důkazy', en: 'Evidence', de: 'Beweismittel', pl: 'Dowody' },
  registry: { cs: 'Registr', en: 'Registry', de: 'Register', pl: 'Rejestr' },
  documents: { cs: 'Dokumenty', en: 'Documents', de: 'Dokumente', pl: 'Dokumenty' },
  chemical_analysis: { cs: 'Chemická laboratoř', en: 'Chemical laboratory', de: 'Chemielabor', pl: 'Laboratorium chemiczne' },
  digital_forensics: { cs: 'Digitální forenzika', en: 'Digital forensics', de: 'Digitale Forensik', pl: 'Informatyka śledcza' },
  technical_operations: { cs: 'Bezpečnostní události', en: 'Security events', de: 'Sicherheitsereignisse', pl: 'Zdarzenia bezpieczeństwa' },
  medical_operations: { cs: 'Zdravotnictví', en: 'Medical', de: 'Medizin', pl: 'Medycyna' },
  court_proceedings: { cs: 'Soudní řízení', en: 'Court proceedings', de: 'Gerichtsverfahren', pl: 'Postępowanie sądowe' },
  prosecution: { cs: 'Obžaloba', en: 'Prosecution', de: 'Anklage', pl: 'Oskarżenie' },
  crisis_management: { cs: 'Operační situace', en: 'Command', de: 'Führung', pl: 'Dowodzenie' },
  communications: { cs: 'Komunikace a briefingy', en: 'Communications', de: 'Kommunikation', pl: 'Komunikacja' },
  scenario_control: { cs: 'Řízení scénáře', en: 'Scenario control', de: 'Szenariosteuerung', pl: 'Sterowanie scenariuszem' },
  evaluation: { cs: 'Evaluace', en: 'Evaluation', de: 'Auswertung', pl: 'Ocena' },
  operation: { cs: 'Operace', en: 'Operation', de: 'Operation', pl: 'Operacja' },
  timeline: { cs: 'Časová osa', en: 'Timeline', de: 'Zeitachse', pl: 'Oś czasu' },
  administration: { cs: 'Správa operace', en: 'Operation admin', de: 'Einsatzverwaltung', pl: 'Administracja operacji' },
};

const SCOPE_LABELS: Record<EventPermissionScope, Record<WizLocale, string>> = {
  EVENT: { cs: 'Celá operace', en: 'Whole operation', de: 'Gesamte Operation', pl: 'Cała operacja' },
  UNIT: { cs: 'Tento tým', en: 'This team', de: 'Dieses Team', pl: 'Ten zespół' },
  OWN: { cs: 'Vlastní záznamy', en: 'Own records', de: 'Eigene Einträge', pl: 'Własne zapisy' },
  ASSIGNED: { cs: 'Přidělené záznamy', en: 'Assigned records', de: 'Zugewiesene Einträge', pl: 'Przypisane zapisy' },
};

const TEMPLATES: Array<{ id: string; labels: Record<WizLocale, string>; capabilities: string[] }> = [
  { id: 'investigation', labels: { cs: 'Vyšetřovací tým', en: 'Investigation team', de: 'Ermittlungsteam', pl: 'Zespół śledczy' }, capabilities: ['investigation', 'incident_operations', 'evidence'] },
  { id: 'forensics', labels: { cs: 'Digitální forenzika', en: 'Digital forensics', de: 'Digitale Forensik', pl: 'Informatyka śledcza' }, capabilities: ['digital_forensics', 'evidence', 'technical_operations'] },
  { id: 'lab', labels: { cs: 'Chemická laboratoř', en: 'Chemical laboratory', de: 'Chemielabor', pl: 'Laboratorium chemiczne' }, capabilities: ['chemical_analysis', 'evidence'] },
  { id: 'medical', labels: { cs: 'Zdravotnický tým', en: 'Medical team', de: 'Medizinteam', pl: 'Zespół medyczny' }, capabilities: ['medical_operations'] },
  { id: 'command', labels: { cs: 'Krizové velení', en: 'Crisis command', de: 'Krisenführung', pl: 'Dowodzenie kryzysowe' }, capabilities: ['crisis_management', 'incident_operations'] },
];

const COPY = {
  cs: {
    bcAdmin: 'Správa', bcAccess: 'Lidé a přístupy', bcTeams: 'Týmy', title: 'Nový tým',
    noEventTitle: 'Vyberte operaci', noEventDesc: 'Pro založení týmu nejprve vyberte operaci v horní liště.',
    noPermTitle: 'Nedostatečné oprávnění', noPermDesc: 'Nemáte oprávnění zakládat týmy v této operaci.',
    steps: ['Tým', 'Členové', 'Pravomoci', 'Kontrola'],
    back: 'Zpět', next: 'Pokračovat', cancel: 'Zrušit', save: 'Vytvořit tým a uložit', saving: 'Ukládám…',
    nameLabel: 'Název týmu', namePlaceholder: 'např. Analytická buňka',
    slugLabel: 'Kód týmu (automaticky)', kindLabel: 'Typ', team: 'Tým', subteam: 'Podtým',
    parentLabel: 'Nadřazený tým', parentNone: '— Bez nadřazeného týmu —',
    descLabel: 'Stručný popis (volitelné)',
    modeEmpty: 'Prázdný tým', modeTemplate: 'Použít vzor agend',
    templateHint: 'Vzor doplní pouze viditelné agendy v menu. Členy ani oprávnění nikdy nekopíruje automaticky.',
    agendasTitle: 'Agendy viditelné v menu týmu', searchAgenda: 'Hledat agendu…',
    selectedCount: (n: number) => `Vybráno: ${n}`,
    step2Intro: 'Vyberte osoby a určete, jakou roli v týmu dostanou. Bez výběru role budou jen členy bez pravomocí.',
    searchUsers: 'Hledat osobu podle jména nebo e-mailu…',
    addMemberCheckbox: 'Přidat do operace (zatím není členem)',
    noRole: 'Bez role (pouze člen)', roleChoiceLabel: 'Role', bindingTeam: 'Pouze v tomto týmu', bindingEvent: 'Celá operace',
    ldapWarning: 'Účet spravuje adresář — synchronizace může členství přepsat.',
    memberInOp: 'Člen operace', memberNotInOp: 'Není v operaci', accountDisabled: 'Deaktivovaný účet',
    selectedMembers: (n: number) => `Vybraní členové: ${n}`,
    step3Intro: 'Vytvořte pojmenované role pro tento tým nebo použijte existující. Výchozí stav nové role je bez oprávnění.',
    addRole: 'Nová role', roleName: 'Název role', roleSlug: 'Kód role', removeRole: 'Odebrat roli',
    cloneFrom: 'Vycházet z role (kopie)', startEmpty: '— Začít prázdnou rolí —',
    searchPerm: 'Hledat akci…', onlyGranted: 'Jen přidělená', showTechKey: 'Technický klíč',
    noGrant: '—',
    warnEventWide: 'Tato volba platí pro celou operaci, nejen pro tento tým.',
    warnHiddenAgenda: 'Právo je pro agendu, která není vybraná v menu tohoto týmu.',
    warnVisibleNoPerm: (ag: string) => `Agenda „${ag}“ je viditelná v menu, ale žádná role v tomto návrhu k ní nemá právo.`,
    step4Intro: 'Zkontrolujte přesný dopad před uložením. Do potvrzení se živé přístupy nemění.',
    summaryTeam: 'Tým', summaryAgendas: 'Agendy', summaryMembers: 'Členové a pravomoci (Před → Po)',
    beforeNoAccess: 'Před: bez přístupu k tomuto týmu',
    afterNoRole: 'Po: člen týmu bez nových oprávnění',
    afterRole: (role: string, scope: string, cnt: number) => `Po: role „${role}“ (${scope}) · ${cnt} oprávnění`,
    noMembersAdded: 'Tým bude založen jako prázdný (členy můžete doplnit později).',
    submitError: 'Nepodařilo se uložit tým.',
    confirmLeave: 'Máte neuložený návrh týmu. Opravdu chcete odejít?',
    loading: 'Načítám podklady operace…',
  },
  en: {
    bcAdmin: 'Admin', bcAccess: 'People & access', bcTeams: 'Teams', title: 'New team',
    noEventTitle: 'Select an operation', noEventDesc: 'Select an operation in the top bar before creating a team.',
    noPermTitle: 'Insufficient permission', noPermDesc: 'You do not have permission to create teams in this operation.',
    steps: ['Team', 'Members', 'Permissions', 'Review'],
    back: 'Back', next: 'Continue', cancel: 'Cancel', save: 'Create team & save', saving: 'Saving…',
    nameLabel: 'Team name', namePlaceholder: 'e.g. Analysis Cell',
    slugLabel: 'Team code (auto-suggested)', kindLabel: 'Type', team: 'Team', subteam: 'Subteam',
    parentLabel: 'Parent team', parentNone: '— No parent team —',
    descLabel: 'Short description (optional)',
    modeEmpty: 'Empty team', modeTemplate: 'Use agenda template',
    templateHint: 'Templates only pre-select visible sidebar agendas. Members and permissions are never copied automatically.',
    agendasTitle: 'Agendas visible in team navigation', searchAgenda: 'Search agendas…',
    selectedCount: (n: number) => `Selected: ${n}`,
    step2Intro: 'Search people and choose their role in the team. Leaving role empty keeps them as a member without grants.',
    searchUsers: 'Search person by name or email…',
    addMemberCheckbox: 'Add to operation (not a member yet)',
    noRole: 'No role (member only)', roleChoiceLabel: 'Role', bindingTeam: 'This team only', bindingEvent: 'Whole operation',
    ldapWarning: 'Directory-managed account — sync may update membership.',
    memberInOp: 'Operation member', memberNotInOp: 'Not in operation', accountDisabled: 'Disabled account',
    selectedMembers: (n: number) => `Selected members: ${n}`,
    step3Intro: 'Create named roles for this team or reuse existing ones. New roles start with zero permissions.',
    addRole: 'New role', roleName: 'Role name', roleSlug: 'Role code', removeRole: 'Remove role',
    cloneFrom: 'Clone from existing role', startEmpty: '— Start empty —',
    searchPerm: 'Search action…', onlyGranted: 'Granted only', showTechKey: 'Technical key',
    noGrant: '—',
    warnEventWide: 'This scope applies to the entire operation, not only this team.',
    warnHiddenAgenda: 'This permission belongs to an agenda hidden in this team.',
    warnVisibleNoPerm: (ag: string) => `Agenda “${ag}” is visible in navigation, but no role here grants access to it.`,
    step4Intro: 'Review exact impact before saving. Live permissions remain unchanged until confirmation.',
    summaryTeam: 'Team', summaryAgendas: 'Agendas', summaryMembers: 'Members & access (Before → After)',
    beforeNoAccess: 'Before: no access to this team',
    afterNoRole: 'After: member with no new permissions',
    afterRole: (role: string, scope: string, cnt: number) => `After: role “${role}” (${scope}) · ${cnt} permissions`,
    noMembersAdded: 'Team will be created empty (members can be added later).',
    submitError: 'Failed to save team.',
    confirmLeave: 'You have an unsaved team draft. Leave this page?',
    loading: 'Loading operation data…',
  },
  de: {
    bcAdmin: 'Verwaltung', bcAccess: 'Personen & Zugriff', bcTeams: 'Teams', title: 'Neues Team',
    noEventTitle: 'Operation wählen', noEventDesc: 'Wählen Sie zuerst oben eine Operation aus.',
    noPermTitle: 'Keine Berechtigung', noPermDesc: 'Sie dürfen in dieser Operation keine Teams erstellen.',
    steps: ['Team', 'Mitglieder', 'Berechtigungen', 'Prüfung'],
    back: 'Zurück', next: 'Weiter', cancel: 'Abbrechen', save: 'Team erstellen & speichern', saving: 'Speichere…',
    nameLabel: 'Teamname', namePlaceholder: 'z. B. Analysezelle',
    slugLabel: 'Teamcode (automatisch)', kindLabel: 'Typ', team: 'Team', subteam: 'Unterteam',
    parentLabel: 'Übergeordnetes Team', parentNone: '— Kein übergeordnetes Team —',
    descLabel: 'Kurzbeschreibung (optional)',
    modeEmpty: 'Leeres Team', modeTemplate: 'Vorlage für Agenden',
    templateHint: 'Vorlagen wählen nur sichtbare Module. Mitglieder und Rechte werden nie automatisch kopiert.',
    agendasTitle: 'Sichtbare Agenden im Menü', searchAgenda: 'Agenda suchen…',
    selectedCount: (n: number) => `Ausgewählt: ${n}`,
    step2Intro: 'Personen wählen und Rolle festlegen. Ohne Rolle bleiben sie Mitglieder ohne Rechte.',
    searchUsers: 'Person nach Name oder E-Mail suchen…',
    addMemberCheckbox: 'Zur Operation hinzufügen',
    noRole: 'Keine Rolle (nur Mitglied)', roleChoiceLabel: 'Rolle', bindingTeam: 'Nur dieses Team', bindingEvent: 'Gesamte Operation',
    ldapWarning: 'Verzeichniskonto — Synchronisierung kann Mitgliedschaft ändern.',
    memberInOp: 'Mitglied', memberNotInOp: 'Nicht in Operation', accountDisabled: 'Deaktiviert',
    selectedMembers: (n: number) => `Ausgewählte Mitglieder: ${n}`,
    step3Intro: 'Benannte Rollen erstellen oder vorhandene nutzen. Neue Rollen starten ohne Rechte.',
    addRole: 'Neue Rolle', roleName: 'Rollenname', roleSlug: 'Rollencode', removeRole: 'Rolle entfernen',
    cloneFrom: 'Aus Rolle kopieren', startEmpty: '— Leer beginnen —',
    searchPerm: 'Aktion suchen…', onlyGranted: 'Nur vergebene', showTechKey: 'Technischer Schlüssel',
    noGrant: '—',
    warnEventWide: 'Gilt für die gesamte Operation, nicht nur dieses Team.',
    warnHiddenAgenda: 'Gehört zu einer nicht ausgewählten Agenda.',
    warnVisibleNoPerm: (ag: string) => `Agenda „${ag}“ ist sichtbar, aber keine Rolle hier hat Rechte dafür.`,
    step4Intro: 'Auswirkung vor dem Speichern prüfen. Live-Rechte ändern sich erst bei Bestätigung.',
    summaryTeam: 'Team', summaryAgendas: 'Agenden', summaryMembers: 'Mitglieder & Rechte (Vorher → Nachher)',
    beforeNoAccess: 'Vorher: kein Zugriff auf dieses Team',
    afterNoRole: 'Nachher: Mitglied ohne neue Rechte',
    afterRole: (role: string, scope: string, cnt: number) => `Nachher: Rolle „${role}“ (${scope}) · ${cnt} Rechte`,
    noMembersAdded: 'Team wird leer angelegt.',
    submitError: 'Team konnte nicht gespeichert werden.',
    confirmLeave: 'Ungespeicherter Teamentwurf vorhanden. Seite verlassen?',
    loading: 'Lade Operationsdaten…',
  },
  pl: {
    bcAdmin: 'Administracja', bcAccess: 'Ludzie i dostęp', bcTeams: 'Zespoły', title: 'Nowy zespół',
    noEventTitle: 'Wybierz operację', noEventDesc: 'Najpierw wybierz operację na górnym pasku.',
    noPermTitle: 'Brak uprawnień', noPermDesc: 'Nie masz uprawnień do tworzenia zespołów w tej operacji.',
    steps: ['Zespół', 'Członkowie', 'Uprawnienia', 'Kontrola'],
    back: 'Wstecz', next: 'Dalej', cancel: 'Anuluj', save: 'Utwórz zespół i zapisz', saving: 'Zapisywanie…',
    nameLabel: 'Nazwa zespołu', namePlaceholder: 'np. Sekcja analityczna',
    slugLabel: 'Kod zespołu (automatyczny)', kindLabel: 'Typ', team: 'Zespół', subteam: 'Podzespół',
    parentLabel: 'Zespół nadrzędny', parentNone: '— Brak —',
    descLabel: 'Krótki opis (opcjonalnie)',
    modeEmpty: 'Pusty zespół', modeTemplate: 'Użyj szablonu agend',
    templateHint: 'Szablon zaznacza tylko widoczne moduły. Członkowie i uprawnienia nigdy nie są kopiowane automatycznie.',
    agendasTitle: 'Agendy widoczne w menu zespołu', searchAgenda: 'Szukaj agendy…',
    selectedCount: (n: number) => `Wybrano: ${n}`,
    step2Intro: 'Wybierz osoby i przypisz im rolę. Bez roli pozostaną członkami bez uprawnień.',
    searchUsers: 'Szukaj osoby po nazwie lub e-mailu…',
    addMemberCheckbox: 'Dodaj do operacji',
    noRole: 'Bez roli (tylko członek)', roleChoiceLabel: 'Rola', bindingTeam: 'Tylko ten zespół', bindingEvent: 'Cała operacja',
    ldapWarning: 'Konto katalogowe — synchronizacja może zmienić członkostwo.',
    memberInOp: 'Członek operacji', memberNotInOp: 'Poza operacją', accountDisabled: 'Konto wyłączone',
    selectedMembers: (n: number) => `Wybrani członkowie: ${n}`,
    step3Intro: 'Utwórz nazwane role lub użyj istniejących. Nowa rola startuje bez uprawnień.',
    addRole: 'Nowa rola', roleName: 'Nazwa roli', roleSlug: 'Kod roli', removeRole: 'Usuń rolę',
    cloneFrom: 'Kopiuj z istniejącej roli', startEmpty: '— Zacznij od pustej —',
    searchPerm: 'Szukaj akcji…', onlyGranted: 'Tylko nadane', showTechKey: 'Klucz techniczny',
    noGrant: '—',
    warnEventWide: 'Zakres obejmuje całą operację, nie tylko ten zespół.',
    warnHiddenAgenda: 'Uprawnienie dotyczy ukrytej agendy.',
    warnVisibleNoPerm: (ag: string) => `Agenda „${ag}” jest widoczna, ale żadna rola nie ma do niej uprawnień.`,
    step4Intro: 'Sprawdź dokładny wpływ przed zapisaniem. Uprawnienia nie zmienią się do potwierdzenia.',
    summaryTeam: 'Zespół', summaryAgendas: 'Agendy', summaryMembers: 'Członkowie i uprawnienia (Przed → Po)',
    beforeNoAccess: 'Przed: brak dostępu do tego zespołu',
    afterNoRole: 'Po: członek bez nowych uprawnień',
    afterRole: (role: string, scope: string, cnt: number) => `Po: rola „${role}” (${scope}) · ${cnt} uprawnień`,
    noMembersAdded: 'Zespół zostanie utworzony jako pusty.',
    submitError: 'Nie udało się zapisać zespołu.',
    confirmLeave: 'Masz niezapisany szkic zespołu. Opuścić stronę?',
    loading: 'Ładowanie danych operacji…',
  },
} as const;

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64);
}

interface DraftRole {
  tempKey: string;
  name: string;
  slug: string;
  slugEdited: boolean;
  permissions: Record<string, EventPermissionScope | ''>;
}

interface SelectedMember {
  userId: string;
  displayName: string;
  email: string;
  inOperation: boolean;
  isLdap: boolean;
  createMembership: boolean;
  roleChoice: string; // '' | 'existing:<roleId>' | 'new:<tempKey>'
  roleBinding: 'UNIT' | 'EVENT';
}

interface UserOption {
  id: string;
  displayName: string;
  email: string;
  status: string;
  authProviders?: string[];
  inOperation: boolean;
}

export default function NewTeamWizardPage() {
  const router = useRouter();
  const { currentEvent, refreshWorkspace } = useEvent();
  const { hasPermission, isPlatformAdmin, viewAs } = useAuth();
  const { locale } = usePreferences();
  const lang = pickLocale(locale);
  const c = COPY[lang];

  const eventId = currentEvent?.id;
  const canManageUnit = !viewAs && Boolean(eventId && hasPermission('unit.manage', eventId));
  const canManageMembers = !viewAs && Boolean(eventId && (isPlatformAdmin || hasPermission('membership.manage', eventId)));

  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [existingUnits, setExistingUnits] = useState<Array<{ id: string; name: string; slug: string; parentUnitId?: string | null }>>([]);
  const [existingRoles, setExistingRoles] = useState<RoleResponse[]>([]);
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);

  // Step 1 state
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [kind, setKind] = useState('TEAM');
  const [parentUnitId, setParentUnitId] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCaps, setSelectedCaps] = useState<string[]>([]);
  const [agendaQuery, setAgendaQuery] = useState('');

  // Step 2 state
  const [userQuery, setUserQuery] = useState('');
  const [members, setMembers] = useState<SelectedMember[]>([]);

  // Step 3 state
  const [draftRoles, setDraftRoles] = useState<DraftRole[]>([]);
  const [activeRoleKey, setActiveRoleKey] = useState('');
  const [permQuery, setPermQuery] = useState('');
  const [onlyGranted, setOnlyGranted] = useState(false);

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const lockRef = useRef(false);
  const dirty = Boolean(name.trim() || selectedCaps.length || members.length || draftRoles.length);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void Promise.all([
      apiClient.getUnits(eventId, controller.signal),
      apiClient.getRoles(eventId, controller.signal),
      apiClient.getMemberships(eventId, controller.signal),
      isPlatformAdmin ? apiClient.listAdminAccounts({ pageSize: 100 }) : Promise.resolve({ ok: true, data: { items: [] } }),
    ])
      .then(([unitsRes, rolesRes, memsRes, acctsRes]) => {
        if (!alive) return;
        if (!unitsRes.ok || !rolesRes.ok || !memsRes.ok) {
          setLoadError(unitsRes.error || rolesRes.error || memsRes.error || c.loading);
          return;
        }
        setExistingUnits(Array.isArray(unitsRes.data) ? unitsRes.data : []);
        setExistingRoles(Array.isArray(rolesRes.data) ? (rolesRes.data as RoleResponse[]) : []);
        const mems: MembershipResponse[] = Array.isArray(memsRes.data) ? memsRes.data : [];
        const byUser = new Map<string, UserOption>();
        for (const m of mems) {
          byUser.set(m.userId, {
            id: m.userId,
            displayName: m.user?.displayName || m.user?.email || m.userId,
            email: m.user?.email || '',
            status: m.user?.status || 'ACTIVE',
            inOperation: m.status === 'ACTIVE',
          });
        }
        const acctItems = (acctsRes as { ok: boolean; data?: { items?: Array<any> } }).data?.items ?? [];
        for (const a of acctItems) {
          const prev = byUser.get(a.id);
          const providers: string[] = Array.isArray(a.identities)
            ? a.identities.map((i: any) => i.providerType)
            : a.providerType ? [a.providerType] : [];
          byUser.set(a.id, {
            id: a.id,
            displayName: a.displayName || prev?.displayName || a.email,
            email: a.email || prev?.email || '',
            status: a.status || prev?.status || 'ACTIVE',
            authProviders: providers,
            inOperation: prev?.inOperation ?? false,
          });
        }
        setUserOptions(Array.from(byUser.values()).sort((a, b) => a.displayName.localeCompare(b.displayName, locale)));
      })
      .catch(() => {
        if (alive) setLoadError(c.submitError);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [eventId, isPlatformAdmin, locale, c.loading, c.submitError]);

  const filteredAgendas = useMemo(() => {
    const q = agendaQuery.trim().toLowerCase();
    if (!q) return CAPABILITY_CATALOG;
    return CAPABILITY_CATALOG.filter((cap) => `${cap.name} ${cap.description} ${cap.key}`.toLowerCase().includes(q));
  }, [agendaQuery]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return userOptions.slice(0, 40);
    return userOptions.filter((u) => `${u.displayName} ${u.email}`.toLowerCase().includes(q)).slice(0, 40);
  }, [userOptions, userQuery]);

  const activeRole = draftRoles.find((r) => r.tempKey === activeRoleKey) ?? draftRoles[0] ?? null;

  const groupedPerms = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    const map = new Map<string, typeof EVENT_PERMISSION_SPECS[number][]>();
    for (const spec of EVENT_PERMISSION_SPECS) {
      if (onlyGranted && activeRole && !activeRole.permissions[spec.permissionKey]) continue;
      if (q && !`${spec.labels[lang]} ${spec.permissionKey} ${AGENDA_LABELS[spec.agendaKey]?.[lang] ?? ''}`.toLowerCase().includes(q)) continue;
      const list = map.get(spec.agendaKey) ?? [];
      list.push(spec);
      map.set(spec.agendaKey, list);
    }
    return Array.from(map.entries());
  }, [permQuery, onlyGranted, activeRole, lang]);

  function addDraftRole(cloneFromId?: string) {
    const tempKey = `role-${Date.now()}-${draftRoles.length + 1}`;
    const source = cloneFromId ? existingRoles.find((r) => r.id === cloneFromId) : undefined;
    const baseName = source ? `${source.name} (kopie)` : `${name.trim() || 'Team'} role ${draftRoles.length + 1}`;
    const perms: Record<string, EventPermissionScope | ''> = {};
    if (source) {
      for (const p of source.permissions) {
        if (p.scope !== 'PLATFORM') perms[p.permissionKey] = p.scope as EventPermissionScope;
      }
    }
    const next: DraftRole = {
      tempKey,
      name: baseName,
      slug: slugify(baseName),
      slugEdited: false,
      permissions: perms,
    };
    setDraftRoles((prev) => [...prev, next]);
    setActiveRoleKey(tempKey);
  }

  function updateActiveRolePerm(permissionKey: string, scope: EventPermissionScope | '') {
    if (!activeRole) return;
    setDraftRoles((prev) =>
      prev.map((r) =>
        r.tempKey === activeRole.tempKey
          ? { ...r, permissions: { ...r.permissions, [permissionKey]: scope } }
          : r
      )
    );
  }

  function toggleMember(u: UserOption) {
    setMembers((prev) => {
      if (prev.some((m) => m.userId === u.id)) return prev.filter((m) => m.userId !== u.id);
      return [
        ...prev,
        {
          userId: u.id,
          displayName: u.displayName,
          email: u.email,
          inOperation: u.inOperation,
          isLdap: Boolean(u.authProviders?.includes('LDAP')),
          createMembership: !u.inOperation && canManageMembers,
          roleChoice: '',
          roleBinding: 'UNIT',
        },
      ];
    });
  }

  const agendaWarnings = useMemo(() => {
    const heldKeys = new Set<string>();
    for (const m of members) {
      if (m.roleChoice.startsWith('new:')) {
        const dr = draftRoles.find((r) => r.tempKey === m.roleChoice.slice(4));
        if (dr) {
          for (const [pk, sc] of Object.entries(dr.permissions)) {
            if (sc) heldKeys.add(pk);
          }
        }
      } else if (m.roleChoice.startsWith('existing:')) {
        const er = existingRoles.find((r) => r.id === m.roleChoice.slice(9));
        if (er) {
          for (const p of er.permissions) heldKeys.add(p.permissionKey);
        }
      }
    }
    const list: string[] = [];
    for (const [agendaKey, reqCaps] of Object.entries(AGENDA_TO_CAPABILITY_KEYS)) {
      const visible = reqCaps.some((cap) => selectedCaps.includes(cap));
      const hasPerm = EVENT_PERMISSION_SPECS.some((s) => s.agendaKey === agendaKey && heldKeys.has(s.permissionKey));
      if (visible && !hasPerm && members.length > 0) {
        list.push(c.warnVisibleNoPerm(AGENDA_LABELS[agendaKey]?.[lang] ?? agendaKey));
      }
    }
    return list;
  }, [members, draftRoles, existingRoles, selectedCaps, lang, c]);

  async function handleSubmit() {
    if (!eventId || lockRef.current || submitting || !name.trim() || !slug.trim()) return;
    lockRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await apiClient.provisionUnit(eventId, {
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        kind,
        description: description.trim() || undefined,
        parentUnitId: parentUnitId || null,
        capabilityKeys: selectedCaps,
        newRoles: draftRoles.map((r) => ({
          tempKey: r.tempKey,
          name: r.name.trim(),
          slug: r.slug.trim().toLowerCase(),
          permissions: Object.entries(r.permissions)
            .filter(([, sc]) => Boolean(sc))
            .map(([permissionKey, scope]) => ({ permissionKey, scope: scope as EventPermissionScope })),
        })),
        members: members.map((m) => ({
          userId: m.userId,
          createMembership: m.createMembership,
          roleId: m.roleChoice.startsWith('existing:') ? m.roleChoice.slice(9) : undefined,
          newRoleTempKey: m.roleChoice.startsWith('new:') ? m.roleChoice.slice(4) : undefined,
          roleBinding: m.roleBinding,
        })),
      });
      if (!res.ok || !res.data) {
        setSubmitError(res.error || c.submitError);
        return;
      }
      await refreshWorkspace();
      router.push(`/admin/units/${res.data.unitId}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : c.submitError);
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  }

  const breadcrumbs = [
    { label: c.bcAdmin, href: '/admin' },
    { label: c.bcAccess },
    { label: c.bcTeams, href: '/admin/units' },
    { label: c.title },
  ];

  if (!eventId) {
    return (
      <AppShell title={c.title} breadcrumbs={breadcrumbs}>
        <EmptyState title={c.noEventTitle} description={c.noEventDesc} />
      </AppShell>
    );
  }
  if (!canManageUnit) {
    return (
      <AppShell title={c.title} breadcrumbs={breadcrumbs}>
        <EmptyState title={c.noPermTitle} description={c.noPermDesc} />
      </AppShell>
    );
  }

  return (
    <AppShell title={c.title} breadcrumbs={breadcrumbs}>
      <div style={{ padding: '14px 22px 84px', display: 'grid', gap: '16px', maxWidth: '1100px' }}>
        {/* Stepper */}
        <ol
          style={{
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            listStyle: 'none',
            padding: 0,
            margin: 0,
            borderBottom: '1px solid var(--border-default)',
            paddingBottom: '10px',
          }}
        >
          {c.steps.map((label, idx) => {
            const active = step === idx;
            const done = step > idx;
            return (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => setStep(idx as 0 | 1 | 2 | 3)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 12px',
                    fontSize: '12.5px',
                    fontWeight: active ? 700 : 500,
                    border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-default)',
                    background: active ? 'var(--accent-subtle)' : done ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--accent-active)' : 'var(--text-primary)',
                    borderRadius: '3px',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                    {done ? <Check size={12} /> : `0${idx + 1}`}
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>

        {loading ? (
          <LoadingState message={c.loading} />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={() => window.location.reload()} />
        ) : (
          <>
            {/* STEP 1: TEAM & AGENDAS */}
            {step === 0 && (
              <div style={{ display: 'grid', gap: '14px' }}>
                <div style={{ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    {c.nameLabel} *
                    <input
                      type="text"
                      value={name}
                      placeholder={c.namePlaceholder}
                      onChange={(e) => {
                        const val = e.target.value;
                        setName(val);
                        if (!slugEdited) setSlug(slugify(val));
                      }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    {c.slugLabel} *
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => {
                        setSlugEdited(true);
                        setSlug(e.target.value.toLowerCase());
                      }}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    {c.kindLabel}
                    <select value={kind} onChange={(e) => setKind(e.target.value)}>
                      <option value="TEAM">{c.team}</option>
                      <option value="SUBTEAM">{c.subteam}</option>
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    {c.parentLabel}
                    <select value={parentUnitId} onChange={(e) => { setParentUnitId(e.target.value); if (e.target.value) setKind('SUBTEAM'); }}>
                      <option value="">{c.parentNone}</option>
                      {existingUnits.filter((u) => !u.parentUnitId).map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                  {c.descLabel}
                  <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} />
                </label>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setSelectedCaps([])}>
                    {c.modeEmpty}
                  </button>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{c.modeTemplate}:</span>
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '12px', minHeight: '30px' }}
                      onClick={() => setSelectedCaps(tpl.capabilities)}
                    >
                      {tpl.labels[lang]}
                    </button>
                  ))}
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Info size={13} aria-hidden="true" /> {c.templateHint}
                </p>

                <section style={{ border: '1px solid var(--border-default)', borderRadius: '4px', padding: '12px', display: 'grid', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '13px' }}>{c.agendasTitle} ({c.selectedCount(selectedCaps.length)})</strong>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Search size={13} />
                      <input type="search" value={agendaQuery} onChange={(e) => setAgendaQuery(e.target.value)} placeholder={c.searchAgenda} />
                    </label>
                  </div>
                  <div style={{ display: 'grid', gap: '4px', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                    {filteredAgendas.map((cap) => {
                      const checked = selectedCaps.includes(cap.key);
                      return (
                        <label
                          key={cap.key}
                          style={{
                            display: 'flex',
                            gap: '8px',
                            alignItems: 'flex-start',
                            padding: '6px 8px',
                            border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                            background: checked ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                            borderRadius: '3px',
                            cursor: 'pointer',
                            fontSize: '12.5px',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedCaps((prev) =>
                                prev.includes(cap.key) ? prev.filter((k) => k !== cap.key) : [...prev, cap.key]
                              )
                            }
                          />
                          <span>
                            <strong>{AGENDA_LABELS[cap.key]?.[lang] ?? cap.name}</strong>
                            {lang === 'en' && (
                              <small style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '11px' }}>{cap.description}</small>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* STEP 2: MEMBERS */}
            {step === 1 && (
              <div style={{ display: 'grid', gap: '12px' }}>
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{c.step2Intro}</p>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: '400px' }}>
                  <Search size={14} />
                  <input
                    type="search"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder={c.searchUsers}
                    style={{ width: '100%' }}
                  />
                </label>

                <div style={{ border: '1px solid var(--border-default)', borderRadius: '4px', maxHeight: '260px', overflowY: 'auto' }}>
                  {filteredUsers.map((u) => {
                    const checked = members.some((m) => m.userId === u.id);
                    const disabled = u.status !== 'ACTIVE' || (!u.inOperation && !canManageMembers);
                    return (
                      <label
                        key={u.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '7px 12px',
                          borderBottom: '1px solid var(--border-subtle)',
                          cursor: disabled ? 'not-allowed' : 'pointer',
                          opacity: disabled ? 0.6 : 1,
                          background: checked ? 'var(--accent-subtle)' : 'transparent',
                          fontSize: '12.5px',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggleMember(u)} />
                          <strong>{u.displayName}</strong>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>{u.email}</span>
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {u.status !== 'ACTIVE' ? c.accountDisabled : u.inOperation ? c.memberInOp : c.memberNotInOp}
                          {u.authProviders?.includes('LDAP') ? ' · LDAP' : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div style={{ display: 'grid', gap: '8px' }}>
                  <strong style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Users size={14} /> {c.selectedMembers(members.length)}
                  </strong>
                  {members.map((m) => (
                    <div
                      key={m.userId}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(180px, 1fr) minmax(180px, 240px) minmax(130px, 160px) auto',
                        gap: '8px',
                        alignItems: 'center',
                        padding: '8px 10px',
                        border: '1px solid var(--border-default)',
                        borderRadius: '3px',
                        background: 'var(--bg-surface)',
                        fontSize: '12.5px',
                      }}
                    >
                      <div>
                        <strong>{m.displayName}</strong>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{m.email}</div>
                        {m.isLdap && (
                          <div style={{ fontSize: '11px', color: 'var(--status-warning)' }}>{c.ldapWarning}</div>
                        )}
                      </div>
                      <select
                        aria-label={`${c.roleChoiceLabel}: ${m.displayName}`}
                        value={m.roleChoice}
                        onChange={(e) =>
                          setMembers((prev) =>
                            prev.map((row) => (row.userId === m.userId ? { ...row, roleChoice: e.target.value } : row))
                          )
                        }
                      >
                        <option value="">{c.noRole}</option>
                        {draftRoles.length > 0 && (
                          <optgroup label={c.steps[2]}>
                            {draftRoles.map((r) => (
                              <option key={r.tempKey} value={`new:${r.tempKey}`}>{r.name}</option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={c.bcTeams}>
                          {existingRoles.map((r) => (
                            <option key={r.id} value={`existing:${r.id}`}>{r.name}</option>
                          ))}
                        </optgroup>
                      </select>
                      <select
                        value={m.roleBinding}
                        disabled={!m.roleChoice}
                        onChange={(e) =>
                          setMembers((prev) =>
                            prev.map((row) =>
                              row.userId === m.userId ? { ...row, roleBinding: e.target.value as 'UNIT' | 'EVENT' } : row
                            )
                          )
                        }
                      >
                        <option value="UNIT">{c.bindingTeam}</option>
                        <option value="EVENT">{c.bindingEvent}</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={c.removeRole}
                        onClick={() => setMembers((prev) => prev.filter((row) => row.userId !== m.userId))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 3: PERMISSIONS */}
            {step === 2 && (
              <div style={{ display: 'grid', gap: '12px' }}>
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{c.step3Intro}</p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" className="btn btn-primary" onClick={() => addDraftRole()}>
                    <Plus size={14} /> {c.addRole}
                  </button>
                  <select
                    aria-label={c.cloneFrom}
                    value=""
                    onChange={(e) => { if (e.target.value) addDraftRole(e.target.value); }}
                  >
                    <option value="">{c.cloneFrom}</option>
                    {existingRoles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>

                {draftRoles.length > 0 && (
                  <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: '220px 1fr' }}>
                    <div style={{ display: 'grid', gap: '4px', alignContent: 'start' }}>
                      {draftRoles.map((r) => {
                        const isActive = activeRole?.tempKey === r.tempKey;
                        const count = Object.values(r.permissions).filter(Boolean).length;
                        return (
                          <button
                            key={r.tempKey}
                            type="button"
                            onClick={() => setActiveRoleKey(r.tempKey)}
                            style={{
                              textAlign: 'left',
                              padding: '8px 10px',
                              border: isActive ? '1px solid var(--accent-primary)' : '1px solid var(--border-default)',
                              background: isActive ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                              borderRadius: '3px',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ fontWeight: 600, fontSize: '12.5px' }}>{r.name}</div>
                            <small style={{ color: 'var(--text-muted)' }}>{count}</small>
                          </button>
                        );
                      })}
                    </div>

                    {activeRole && (
                      <div style={{ border: '1px solid var(--border-default)', borderRadius: '4px', padding: '12px', display: 'grid', gap: '10px' }}>
                        <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: '1fr 1fr auto', alignItems: 'end' }}>
                          <label style={{ display: 'grid', gap: '3px', fontSize: '12px', fontWeight: 600 }}>
                            {c.roleName}
                            <input
                              type="text"
                              value={activeRole.name}
                              onChange={(e) => {
                                const v = e.target.value;
                                setDraftRoles((prev) =>
                                  prev.map((r) =>
                                    r.tempKey === activeRole.tempKey
                                      ? { ...r, name: v, slug: r.slugEdited ? r.slug : slugify(v) }
                                      : r
                                  )
                                );
                              }}
                            />
                          </label>
                          <label style={{ display: 'grid', gap: '3px', fontSize: '12px', fontWeight: 600 }}>
                            {c.roleSlug}
                            <input
                              type="text"
                              value={activeRole.slug}
                              style={{ fontFamily: 'var(--font-mono)' }}
                              onChange={(e) => {
                                const v = e.target.value.toLowerCase();
                                setDraftRoles((prev) =>
                                  prev.map((r) => (r.tempKey === activeRole.tempKey ? { ...r, slug: v, slugEdited: true } : r))
                                );
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setDraftRoles((prev) => prev.filter((r) => r.tempKey !== activeRole.tempKey));
                              setMembers((prev) =>
                                prev.map((m) => (m.roleChoice === `new:${activeRole.tempKey}` ? { ...m, roleChoice: '' } : m))
                              );
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <input
                            type="search"
                            value={permQuery}
                            onChange={(e) => setPermQuery(e.target.value)}
                            placeholder={c.searchPerm}
                            style={{ minWidth: '220px' }}
                          />
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
                            <input type="checkbox" checked={onlyGranted} onChange={(e) => setOnlyGranted(e.target.checked)} />
                            {c.onlyGranted}
                          </label>
                        </div>

                        <div style={{ display: 'grid', gap: '10px', maxHeight: '380px', overflowY: 'auto' }}>
                          {groupedPerms.map(([agendaKey, specs]) => {
                            const reqCaps = AGENDA_TO_CAPABILITY_KEYS[agendaKey];
                            const agendaHidden = reqCaps ? !reqCaps.some((cap) => selectedCaps.includes(cap)) : false;
                            return (
                              <div key={agendaKey} style={{ display: 'grid', gap: '4px' }}>
                                <strong style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
                                  {AGENDA_LABELS[agendaKey]?.[lang] ?? agendaKey}
                                </strong>
                                {specs.map((spec) => {
                                  const selectedScope = activeRole.permissions[spec.permissionKey] ?? '';
                                  return (
                                    <div
                                      key={spec.permissionKey}
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '5px 8px',
                                        background: selectedScope ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                                        border: '1px solid var(--border-subtle)',
                                        borderRadius: '3px',
                                        fontSize: '12.5px',
                                      }}
                                    >
                                      <div>
                                        <div>{spec.labels[lang]}</div>
                                        {selectedScope === 'EVENT' && (
                                          <small style={{ color: 'var(--status-warning)', display: 'block' }}>{c.warnEventWide}</small>
                                        )}
                                        {selectedScope && agendaHidden && (
                                          <small style={{ color: 'var(--status-warning)', display: 'block' }}>{c.warnHiddenAgenda}</small>
                                        )}
                                        <details style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                          <summary>{c.showTechKey}</summary>
                                          <code>{spec.permissionKey}</code>
                                        </details>
                                      </div>
                                      <select
                                        aria-label={spec.labels[lang]}
                                        value={selectedScope}
                                        onChange={(e) => updateActiveRolePerm(spec.permissionKey, e.target.value as EventPermissionScope | '')}
                                        style={{ minWidth: '160px' }}
                                      >
                                        <option value="">{c.noGrant}</option>
                                        {spec.allowedScopes.map((sc) => (
                                          <option key={sc} value={sc}>{SCOPE_LABELS[sc][lang]}</option>
                                        ))}
                                      </select>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: REVIEW */}
            {step === 3 && (
              <div style={{ display: 'grid', gap: '14px' }}>
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{c.step4Intro}</p>
                {agendaWarnings.length > 0 && (
                  <div
                    role="status"
                    style={{
                      border: '1px solid var(--status-warning)',
                      background: 'rgba(152, 85, 0, 0.08)',
                      padding: '10px 12px',
                      borderRadius: '3px',
                      display: 'grid',
                      gap: '4px',
                      fontSize: '12.5px',
                    }}
                  >
                    {agendaWarnings.map((w) => (
                      <div key={w} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <AlertTriangle size={14} style={{ color: 'var(--status-warning)' }} /> {w}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ border: '1px solid var(--border-default)', borderRadius: '4px', padding: '12px', display: 'grid', gap: '8px' }}>
                  <div>
                    <strong>{c.summaryTeam}:</strong> {name} (<code>{slug}</code>) · {kind === 'SUBTEAM' ? c.subteam : c.team}
                  </div>
                  <div>
                    <strong>{c.summaryAgendas}:</strong>{' '}
                    {selectedCaps.length
                      ? selectedCaps.map((k) => AGENDA_LABELS[k]?.[lang] ?? k).join(', ')
                      : '—'}
                  </div>
                </div>

                <div style={{ border: '1px solid var(--border-default)', borderRadius: '4px', padding: '12px', display: 'grid', gap: '8px' }}>
                  <strong>{c.summaryMembers}</strong>
                  {members.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{c.noMembersAdded}</p>
                  ) : (
                    members.map((m) => {
                      let roleName = '';
                      let permCount = 0;
                      if (m.roleChoice.startsWith('new:')) {
                        const r = draftRoles.find((x) => x.tempKey === m.roleChoice.slice(4));
                        if (r) {
                          roleName = r.name;
                          permCount = Object.values(r.permissions).filter(Boolean).length;
                        }
                      } else if (m.roleChoice.startsWith('existing:')) {
                        const r = existingRoles.find((x) => x.id === m.roleChoice.slice(9));
                        if (r) {
                          roleName = r.name;
                          permCount = r.permissions.length;
                        }
                      }
                      const bindingText = m.roleBinding === 'EVENT' ? c.bindingEvent : c.bindingTeam;
                      return (
                        <div key={m.userId} style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '8px', fontSize: '12.5px' }}>
                          <strong>{m.displayName}</strong> <span style={{ color: 'var(--text-secondary)' }}>({m.email})</span>
                          <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{c.beforeNoAccess}</div>
                          <div style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                            {roleName ? c.afterRole(roleName, bindingText, permCount) : c.afterNoRole}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {submitError && (
                  <div role="alert" style={{ color: 'var(--status-danger)', fontSize: '13px', fontWeight: 600 }}>
                    {submitError}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Bottom Action Bar */}
      <div
        style={{
          position: 'sticky',
          bottom: 0,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          padding: '10px 22px',
          background: 'var(--bg-panel)',
          borderTop: '1px solid var(--border-default)',
          zIndex: 20,
        }}
      >
        <div style={{ display: 'flex', gap: '8px' }}>
          <Link
            href="/admin/units"
            className="btn btn-secondary"
            onClick={(e) => {
              if (dirty && !window.confirm(c.confirmLeave)) e.preventDefault();
            }}
          >
            {c.cancel}
          </Link>
          {step > 0 && (
            <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2 | 3)}>
              <ArrowLeft size={14} /> {c.back}
            </button>
          )}
        </div>
        {step < 3 ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={step === 0 && (!name.trim() || !slug.trim())}
            onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2 | 3)}
          >
            {c.next} <ArrowRight size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting || !name.trim() || !slug.trim()}
            onClick={() => void handleSubmit()}
          >
            {submitting ? c.saving : c.save}
          </button>
        )}
      </div>
    </AppShell>
  );
}
