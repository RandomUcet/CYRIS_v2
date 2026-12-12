import type {RolePermissionEntry} from '@cyris/contracts';
const scopeOrder=['PLATFORM','EVENT','UNIT','OWN','ASSIGNED'] as const;
/** Display only scopes actually granted by the event-specific role. */
export function roleScopes(entries:readonly RolePermissionEntry[]|null|undefined):string[]{
  const present=new Set((entries??[]).map(entry=>entry.scope));
  return scopeOrder.filter(scope=>present.has(scope));
}
/** Search and count real atomic permissions; never substitute a guessed standard role. */
export function rolePermissionKeys(entries:readonly RolePermissionEntry[]|null|undefined):string[]{
  return Array.from(new Set((entries??[]).map(entry=>entry.permissionKey))).sort();
}

/** Filter only the catalog view; the underlying grants are never modified. */
export function permissionsWithinScope(entries: readonly RolePermissionEntry[], scope: string): readonly RolePermissionEntry[] {
  return scope === 'ALL' ? entries : entries.filter(grant => grant.scope === scope);
}

export function roleSearchText(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** Match every term against this role's labels and currently visible grants. */
export function roleMatchesSearch(query: string, fields: readonly string[]): boolean {
  const tokens = roleSearchText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const normalized = fields.map(roleSearchText);
  return tokens.every(token => normalized.some(field => field.includes(token)));
}

type Labels=readonly [string,string,string,string];
const choose=(locale:string,v:Labels)=>v[locale==='cs'?0:locale==='de'?2:locale==='pl'?3:1];
const stock:Record<string,{original:string;label:Labels}>={
 'team-member':{original:'Team Member',label:['Člen týmu','Team member','Teammitglied','Członek zespołu']},
 'exercise-organizer':{original:'Exercise Organizer',label:['Organizátor operace','Operation organizer','Einsatzleitung','Organizator operacji']},
 'laboratory-worker':{original:'Laboratory Worker',label:['Laboratorní pracovník','Laboratory worker','Labormitarbeiter','Pracownik laboratorium']},
 'laboratory-leader':{original:'Laboratory Leader',label:['Vedoucí laboratoře','Laboratory leader','Laborleitung','Kierownik laboratorium']},
 'laboratory-requester':{original:'Laboratory Requester',label:['Žadatel o laboratorní analýzu','Laboratory requester','Laborauftraggeber','Zleceniodawca analiz']},
 'legal-request-responder':{original:'Vyřizování právních žádanek',label:['Vyřizování právních žádanek','Legal request responder','Rechtliche Anfragen bearbeiten','Obsługa wniosków prawnych']},
};
export function roleDisplayName(locale:string,slug:string,name:string){const entry=Object.hasOwn(stock,slug)?stock[slug]:undefined;return entry&&name===entry.original?choose(locale,entry.label):name;}
const stockDescriptions: Record<string, { original: string; label: Labels }> = {
  'team-member': {
    original: 'Least-privilege event access for operational team members',
    label: ['Základní přístup do operace s minimálními oprávněními pro členy týmu',
      'Basic operation access with minimum permissions for team members',
      'Grundzugriff auf den Einsatz mit minimalen Berechtigungen für Teammitglieder',
      'Podstawowy dostęp do operacji z minimalnymi uprawnieniami dla członków zespołu'],
  },
  'exercise-organizer': {
    original: 'Exercise-scoped coordination, support and corrective authority; no platform administration',
    label: ['Koordinace, podpora a nápravná opatření v rámci operace; bez správy platformy',
      'Coordination, support and corrective actions within the operation; no platform administration',
      'Koordination, Unterstützung und Korrekturmaßnahmen im Einsatz; keine Plattformverwaltung',
      'Koordynacja, wsparcie i działania naprawcze w ramach operacji; bez zarządzania platformą'],
  },
  'laboratory-worker': {
    original: 'Processes laboratory work assigned to the member or unit',
    label: ['Zpracovává laboratorní práci přidělenou pracovníkovi nebo jednotce',
      'Processes laboratory work assigned to the member or unit',
      'Bearbeitet Laboraufträge, die der Person oder der Einheit zugewiesen sind',
      'Realizuje prace laboratoryjne przydzielone pracownikowi lub jednostce'],
  },
  'laboratory-leader': {
    original: 'Coordinates laboratory workload within assigned units',
    label: ['Koordinuje laboratorní práci v přidělených jednotkách',
      'Coordinates laboratory workload within assigned units',
      'Koordiniert die Laborarbeit in den zugewiesenen Einheiten',
      'Koordynuje prace laboratoryjne w przydzielonych jednostkach'],
  },
  'laboratory-requester': {
    original: 'Requests laboratory analysis and reads own results',
    label: ['Žádá o laboratorní analýzy a čte výsledky vlastních žádanek',
      'Requests laboratory analysis and reads own results',
      'Fordert Laboranalysen an und liest die Ergebnisse eigener Anfragen',
      'Zleca analizy laboratoryjne i odczytuje wyniki własnych wniosków'],
  },
  'legal-request-responder': {
    original: 'Receives and responds to addressed legal requests without granting access to judicial cases or underlying records.',
    label: ['Přijímá a vyřizuje adresované právní žádanky bez přístupu k soudním spisům a podkladovým záznamům.',
      'Receives and responds to addressed legal requests without granting access to judicial cases or underlying records.',
      'Empfängt und bearbeitet zugewiesene rechtliche Anfragen ohne Zugriff auf Gerichtsakten oder zugrunde liegende Unterlagen.',
      'Odbiera i obsługuje skierowane do niego wnioski prawne bez dostępu do akt sądowych ani dokumentacji źródłowej.'],
  },
};

/** Official text is localized at render time; never replace an edited or custom description. */
export function roleDisplayDescription(locale: string, slug: string, name: string, description?: string | null) {
  const entry = Object.hasOwn(stockDescriptions, slug) ? stockDescriptions[slug] : undefined;
  return entry && stock[slug]?.original === name && description === entry.original
    ? choose(locale, entry.label)
    : description;
}

const exact:Record<string,Labels>={
 'court.request.read':['Prohlížet právní žádanky','Read legal requests','Rechtliche Anfragen lesen','Odczyt wniosków prawnych'],
 'court.request.create':['Vytvářet právní žádanky','Create legal requests','Rechtliche Anfragen erstellen','Tworzenie wniosków prawnych'],
 'court.request.respond':['Vyřizovat právní žádanky','Respond to legal requests','Rechtliche Anfragen bearbeiten','Obsługa wniosków prawnych'],
 'command.defcon.change':['Měnit stav DEFCON','Change DEFCON','DEFCON ändern','Zmiana DEFCON'],
};
const domain:Record<string,Labels>={event:['operace','operation','Einsatz','operacja'],unit:['jednotky','units','Einheiten','jednostki'],registry:['registr','registry','Register','rejestr'],timeline:['časová osa','timeline','Zeitleiste','oś czasu'],briefing:['briefingy','briefings','Briefings','odprawy'],task:['úkoly','tasks','Aufgaben','zadania'],case:['případy','cases','Fälle','sprawy'],evidence:['důkazy','evidence','Beweise','dowody'],lab:['laboratoř','laboratory','Labor','laboratorium'],forensics:['digitální forenzika','digital forensics','digitale Forensik','informatyka śledcza'],court:['soudní agenda','court','Gericht','sąd'],medical:['zdravotnictví','medical','Medizin','medycyna'],document:['dokumenty','documents','Dokumente','dokumenty'],incident:['incidenty','incidents','Vorfälle','incydenty'],evaluation:['vyhodnocení','evaluation','Auswertung','ocena'],scenario:['scénář','scenario','Szenario','scenariusz'],membership:['členství','memberships','Mitgliedschaften','członkostwo'],role:['role','roles','Rollen','role'],audit:['audit','audit','Audit','audyt'],command:['velení','command','Führung','dowodzenie']};
const action:Record<string,Labels>={read:['Čtení','Read','Lesen','Odczyt'],create:['Vytváření','Create','Erstellen','Tworzenie'],update:['Úpravy','Update','Bearbeiten','Edycja'],delete:['Odstranění','Delete','Löschen','Usuwanie'],manage:['Správa','Manage','Verwalten','Zarządzanie'],assign:['Přidělování','Assign','Zuweisen','Przydzielanie'],reassign:['Přeřazování','Reassign','Neu zuweisen','Ponowne przydzielanie'],acknowledge:['Potvrzení přijetí','Acknowledge','Bestätigen','Potwierdzenie'],request:['Podávání žádostí','Request','Anfragen','Składanie wniosków'],accept:['Převzetí','Accept','Annehmen','Przyjęcie'],work:['Zpracování','Work','Bearbeiten','Realizacja'],complete:['Dokončení','Complete','Abschließen','Ukończenie'],approve:['Schválení','Approve','Genehmigen','Zatwierdzenie'],transfer:['Předání','Transfer','Übergeben','Przekazanie'],publish:['Zveřejnění','Publish','Veröffentlichen','Publikowanie'],close:['Uzavření','Close','Schließen','Zamknięcie'],cancel:['Zrušení','Cancel','Abbrechen','Anulowanie']};
export function permissionDisplay(locale:string,key:string){
 if(Object.hasOwn(exact,key))return choose(locale,exact[key]!);
 const parts=key.split('.');
 if(parts.length!==2||!Object.hasOwn(domain,parts[0]!)||!Object.hasOwn(action,parts[1]!))return key;
 return choose(locale,action[parts[1]!]!)+' · '+choose(locale,domain[parts[0]!]!);
}
