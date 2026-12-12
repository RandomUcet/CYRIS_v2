import type { SupportedLocale } from '@/lib/i18n';

export const lockCopy = {
  cs: {
    action: 'Uzamknout hodnocení', heading: 'Uzamknout hodnocení této operace?',
    explanation: 'Po uzamčení už nelze přidávat cíle ani přidávat nebo upravovat pozorování.',
    cancel: 'Zrušit', confirm: 'Potvrdit uzamčení', pending: 'Uzamykám…',
    locked: 'Hodnocení je uzamčeno.', published: 'Hodnocení je zveřejněno.',
    unknown: 'Uzamčení se nepodařilo potvrdit. Nejdřív obnovte stav hodnocení.',
    rejected: 'Uzamčení nebylo provedeno. Ověřte oprávnění a stav hodnocení.',
  },
  en: {
    action: 'Lock evaluation', heading: 'Lock evaluation for this operation?',
    explanation: 'Once locked, no new objectives or observations can be added, and observations cannot be edited.',
    cancel: 'Cancel', confirm: 'Confirm lock', pending: 'Locking…',
    locked: 'Evaluation is locked.', published: 'Evaluation is published.',
    unknown: 'Lock could not be confirmed. Refresh the evaluation status first.',
    rejected: 'Evaluation was not locked. Check permissions and the evaluation status.',
  },
  de: {
    action: 'Bewertung sperren', heading: 'Bewertung dieser Operation sperren?',
    explanation: 'Nach der Sperrung können keine Ziele oder Beobachtungen hinzugefügt und keine Beobachtungen bearbeitet werden.',
    cancel: 'Abbrechen', confirm: 'Sperrung bestätigen', pending: 'Wird gesperrt…',
    locked: 'Die Bewertung ist gesperrt.', published: 'Die Bewertung ist veröffentlicht.',
    unknown: 'Die Sperrung konnte nicht bestätigt werden. Aktualisieren Sie zuerst den Status.',
    rejected: 'Die Bewertung wurde nicht gesperrt. Prüfen Sie Berechtigungen und Status.',
  },
  pl: {
    action: 'Zablokuj ocenę', heading: 'Zablokować ocenę tej operacji?',
    explanation: 'Po zablokowaniu nie można dodawać celów ani dodawać lub edytować obserwacji.',
    cancel: 'Anuluj', confirm: 'Potwierdź blokadę', pending: 'Blokowanie…',
    locked: 'Ocena jest zablokowana.', published: 'Ocena została opublikowana.',
    unknown: 'Nie udało się potwierdzić blokady. Najpierw odśwież stan oceny.',
    rejected: 'Ocena nie została zablokowana. Sprawdź uprawnienia i stan oceny.',
  },
} satisfies Record<SupportedLocale, Record<'action' | 'heading' | 'explanation' | 'cancel' | 'confirm' | 'pending' | 'locked' | 'published' | 'unknown' | 'rejected', string>>;
