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
