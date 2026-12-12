import type { TaskAction } from '@cyris/contracts';
import type { ParticipantLocale } from '../../my-work/my-work-copy';

type TaskDetailCopy = {
  tasks: string;
  task: string;
  myWork: string;
  assignee: string;
  assignedTeam: string;
  requestingTeam: string;
  due: string;
  source: string;
  openRecord: string;
  blockReason: string;
  cancellationReason: string;
  result: string;
  completionNote: string;
  reason: string;
  team: string;
  confirm: string;
  back: string;
  retry: string;
  loadingOptions: string;
  loadError: string;
  assignmentError: string;
  actionError: string;
  checkingCurrent: string;
  unavailableDraft: string;
  discardDraft: string;
  discardDraftConfirm: string;
  saved: string;
  confirmLeave: string;
  history: string;
  created: string;
  acknowledged: string;
  started: string;
  completed: string;
  resume: string;
  actions: Record<TaskAction, string>;
};

const taskDetailCopy: Record<ParticipantLocale, TaskDetailCopy> = {
  cs: {
    tasks: 'Úkoly', task: 'Úkol', myWork: 'Moje práce', assignee: 'Řešitel',
    assignedTeam: 'Přidělený tým', requestingTeam: 'Zadávající tým', due: 'Termín',
    source: 'Související záznam', openRecord: 'Otevřít záznam', blockReason: 'Překážka',
    cancellationReason: 'Důvod zrušení', result: 'Výsledek', completionNote: 'Výsledek práce (nepovinné)',
    reason: 'Důvod', team: 'Tým', confirm: 'Potvrdit', back: 'Zpět', retry: 'Zkusit znovu',
    loadingOptions: 'Načítám možnosti přiřazení…', loadError: 'Úkol se nepodařilo načíst.',
    assignmentError: 'Možnosti přiřazení se nepodařilo načíst.',
    actionError: 'Změnu se nepodařilo potvrdit. Zkontrolujte aktuální stav úkolu.',
    checkingCurrent: 'Ověřuji aktuální stav úkolu…',
    unavailableDraft: 'Akce už není dostupná. Rozepsaný text si ještě můžete zkopírovat.',
    discardDraft: 'Zahodit rozepsaný text',
    discardDraftConfirm: 'Zahodit neuložený text?',
    saved: 'Změna uložena.', confirmLeave: 'Rozepsaný text není uložen. Opustit úkol?',
    history: 'Průběh úkolu', created: 'Vytvořeno', acknowledged: 'Převzato',
    started: 'Zahájeno', completed: 'Dokončeno', resume: 'Pokračovat v práci',
    actions: {
      acknowledge: 'Potvrdit převzetí', start: 'Zahájit práci', complete: 'Dokončit',
      block: 'Označit překážku', cancel: 'Zrušit úkol', reopen: 'Znovu otevřít', assign: 'Změnit přiřazení',
    },
  },
  en: {
    tasks: 'Tasks', task: 'Task', myWork: 'My Work', assignee: 'Assignee',
    assignedTeam: 'Assigned team', requestingTeam: 'Requesting team', due: 'Due',
    source: 'Related record', openRecord: 'Open record', blockReason: 'Block reason',
    cancellationReason: 'Cancellation reason', result: 'Result', completionNote: 'Completion note (optional)',
    reason: 'Reason', team: 'Team', confirm: 'Confirm', back: 'Back', retry: 'Try again',
    loadingOptions: 'Loading assignment options…', loadError: 'Unable to load the task.',
    assignmentError: 'Unable to load assignment options.',
    actionError: 'The change could not be confirmed. Check the current task status.',
    checkingCurrent: 'Checking the current task status…',
    unavailableDraft: 'This action is no longer available. You can still copy your unsaved note.',
    discardDraft: 'Discard unsaved note',
    discardDraftConfirm: 'Discard the unsaved note?',
    saved: 'Change saved.', confirmLeave: 'The note is unsaved. Leave this task?',
    history: 'Task history', created: 'Created', acknowledged: 'Acknowledged',
    started: 'Started', completed: 'Completed', resume: 'Resume work',
    actions: {
      acknowledge: 'Acknowledge', start: 'Start work', complete: 'Complete',
      block: 'Block', cancel: 'Cancel task', reopen: 'Reopen', assign: 'Reassign',
    },
  },
  de: {
    tasks: 'Aufgaben', task: 'Aufgabe', myWork: 'Meine Aufgaben', assignee: 'Zuständige Person',
    assignedTeam: 'Zuständiges Team', requestingTeam: 'Auftraggebendes Team', due: 'Frist',
    source: 'Verknüpfter Vorgang', openRecord: 'Vorgang öffnen', blockReason: 'Grund der Blockierung',
    cancellationReason: 'Grund für den Abbruch', result: 'Ergebnis', completionNote: 'Ergebnis (optional)',
    reason: 'Grund', team: 'Team', confirm: 'Bestätigen', back: 'Zurück', retry: 'Erneut versuchen',
    loadingOptions: 'Zuweisungsoptionen werden geladen…', loadError: 'Die Aufgabe konnte nicht geladen werden.',
    assignmentError: 'Die Zuweisungsoptionen konnten nicht geladen werden.',
    actionError: 'Die Änderung konnte nicht bestätigt werden. Prüfen Sie den aktuellen Aufgabenstatus.',
    checkingCurrent: 'Der aktuelle Aufgabenstatus wird geprüft…',
    unavailableDraft: 'Diese Aktion ist nicht mehr verfügbar. Sie können Ihre ungespeicherte Notiz noch kopieren.',
    discardDraft: 'Ungespeicherte Notiz verwerfen',
    discardDraftConfirm: 'Ungespeicherte Notiz verwerfen?',
    saved: 'Änderung gespeichert.', confirmLeave: 'Die Notiz ist ungespeichert. Aufgabe verlassen?',
    history: 'Aufgabenverlauf', created: 'Erstellt', acknowledged: 'Übernommen',
    started: 'Begonnen', completed: 'Abgeschlossen', resume: 'Arbeit fortsetzen',
    actions: {
      acknowledge: 'Übernahme bestätigen', start: 'Arbeit beginnen', complete: 'Abschließen',
      block: 'Blockierung melden', cancel: 'Aufgabe abbrechen', reopen: 'Wieder öffnen', assign: 'Neu zuweisen',
    },
  },
  pl: {
    tasks: 'Zadania', task: 'Zadanie', myWork: 'Moja praca', assignee: 'Osoba odpowiedzialna',
    assignedTeam: 'Przydzielony zespół', requestingTeam: 'Zespół zlecający', due: 'Termin',
    source: 'Powiązany wpis', openRecord: 'Otwórz wpis', blockReason: 'Przyczyna blokady',
    cancellationReason: 'Powód anulowania', result: 'Wynik', completionNote: 'Wynik pracy (opcjonalnie)',
    reason: 'Powód', team: 'Zespół', confirm: 'Potwierdź', back: 'Wstecz', retry: 'Spróbuj ponownie',
    loadingOptions: 'Wczytywanie opcji przydziału…', loadError: 'Nie udało się wczytać zadania.',
    assignmentError: 'Nie udało się wczytać opcji przydziału.',
    actionError: 'Nie udało się potwierdzić zmiany. Sprawdź aktualny stan zadania.',
    checkingCurrent: 'Sprawdzanie aktualnego stanu zadania…',
    unavailableDraft: 'Ta czynność nie jest już dostępna. Możesz jeszcze skopiować niezapisaną notatkę.',
    discardDraft: 'Odrzuć niezapisaną notatkę',
    discardDraftConfirm: 'Odrzucić niezapisaną notatkę?',
    saved: 'Zapisano zmianę.', confirmLeave: 'Notatka nie została zapisana. Opuścić zadanie?',
    history: 'Historia zadania', created: 'Utworzono', acknowledged: 'Przyjęto',
    started: 'Rozpoczęto', completed: 'Zakończono', resume: 'Wznów pracę',
    actions: {
      acknowledge: 'Potwierdź przyjęcie', start: 'Rozpocznij pracę', complete: 'Zakończ',
      block: 'Zgłoś blokadę', cancel: 'Anuluj zadanie', reopen: 'Otwórz ponownie', assign: 'Zmień przydział',
    },
  },
};

export default taskDetailCopy;
