import { serviceModuleLabels, type ServiceModule } from '@cyris/contracts';

const translatedModules:Record<ServiceModule,readonly [string,string]>={
 tasks:['Aufgaben','Zadania'],cases:['Fälle','Sprawy'],incidents:['Vorfälle','Incydenty'],registry:['Register','Rejestry'],relationships:['Beziehungen','Powiązania'],evidence:['Beweise','Dowody'],documents:['Dokumente','Dokumenty'],lab:['Labor','Laboratorium'],forensics:['Digitale Forensik','Informatyka śledcza'],court:['Gericht','Sąd'],medical:['Medizinische Einsätze','Operacje medyczne'],briefings:['Briefings','Odprawy'],timeline:['Zeitleiste','Oś czasu'],intelligence:['KI-Assistent','Asystent AI'],evaluation:['Auswertung','Ocena'],command:['Führung','Dowodzenie'],scenario:['Szenariosteuerung','Sterowanie scenariuszem'],
};

export function serviceModuleLabel(module: ServiceModule, locale: string) {
  if (locale === 'de') return translatedModules[module][0];
  if (locale === 'pl') return translatedModules[module][1];
  return serviceModuleLabels[module][locale === 'cs' ? 'cs' : 'en'];
}
