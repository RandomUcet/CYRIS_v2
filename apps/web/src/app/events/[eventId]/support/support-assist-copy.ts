import type { SupportLocale } from './support-copy';

interface AssistCopy {
  suggestReply: string;
  prepareHandover: string;
  preparing: string;
  busy: string;
  stale: string;
  replyError: string;
  handoverError: string;
  copied: string;
  selected: string;
  replyTitle: string;
  handoverTitle: string;
  handoverNotes: string;
  appendReply: string;
  insertReply: string;
  copy: string;
  dismiss: string;
}

export const supportAssistCopy: Record<SupportLocale, AssistCopy> = {
  cs: {
    suggestReply: 'Navrhnout odpověď',
    prepareHandover: 'Připravit předání směny',
    preparing: 'Připravuji návrh…',
    busy: 'AI je vytížená. Můžete pokračovat ručně nebo návrh za chvíli zkusit znovu.',
    stale: 'Obnovte žádost nebo frontu a otevřete návrh znovu.',
    replyError: 'Návrh není k dispozici. Napište odpověď ručně nebo obnovte žádost a zkuste to znovu.',
    handoverError: 'Návrh předání není k dispozici. Obnovte frontu a zkuste to znovu.',
    copied: 'Text byl zkopírován.',
    selected: 'Text je vybraný. Zkopírujte ho do schránky.',
    replyTitle: 'Návrh odpovědi',
    handoverTitle: 'Předání směny',
    handoverNotes: 'Podklad pro předání směny',
    appendReply: 'Připojit k rozepsané odpovědi',
    insertReply: 'Vložit do odpovědi',
    copy: 'Kopírovat',
    dismiss: 'Zavřít návrh',
  },
  en: {
    suggestReply: 'Suggest a reply',
    prepareHandover: 'Prepare shift handover',
    preparing: 'Preparing a draft…',
    busy: 'AI is busy. Continue manually or try again shortly.',
    stale: 'Refresh the request or queue and open the draft again.',
    replyError: 'The suggestion is unavailable. Write a reply or refresh the request and try again.',
    handoverError: 'The handover draft is unavailable. Refresh the queue and try again.',
    copied: 'Text copied.',
    selected: 'Text selected. Use your copy command.',
    replyTitle: 'Suggested reply',
    handoverTitle: 'Shift handover',
    handoverNotes: 'Shift handover notes',
    appendReply: 'Append to my reply',
    insertReply: 'Use in reply',
    copy: 'Copy',
    dismiss: 'Dismiss draft',
  },
  de: {
    suggestReply: 'Antwort vorschlagen',
    prepareHandover: 'Schichtübergabe vorbereiten',
    preparing: 'Entwurf wird vorbereitet…',
    busy: 'Die KI ist ausgelastet. Arbeiten Sie manuell weiter oder versuchen Sie es später erneut.',
    stale: 'Aktualisieren Sie die Anfrage oder die Warteschlange und öffnen Sie den Entwurf erneut.',
    replyError: 'Der Vorschlag ist nicht verfügbar. Schreiben Sie die Antwort oder aktualisieren Sie die Anfrage und versuchen Sie es erneut.',
    handoverError: 'Der Übergabeentwurf ist nicht verfügbar. Aktualisieren Sie die Warteschlange und versuchen Sie es erneut.',
    copied: 'Text kopiert.',
    selected: 'Der Text ist ausgewählt. Kopieren Sie ihn in die Zwischenablage.',
    replyTitle: 'Antwortvorschlag',
    handoverTitle: 'Schichtübergabe',
    handoverNotes: 'Notizen zur Schichtübergabe',
    appendReply: 'An meine Antwort anhängen',
    insertReply: 'In Antwort übernehmen',
    copy: 'Kopieren',
    dismiss: 'Entwurf schließen',
  },
  pl: {
    suggestReply: 'Zaproponuj odpowiedź',
    prepareHandover: 'Przygotuj przekazanie zmiany',
    preparing: 'Przygotowywanie szkicu…',
    busy: 'AI jest zajęta. Kontynuuj ręcznie lub spróbuj ponownie za chwilę.',
    stale: 'Odśwież zgłoszenie lub kolejkę i otwórz szkic ponownie.',
    replyError: 'Propozycja jest niedostępna. Napisz odpowiedź lub odśwież zgłoszenie i spróbuj ponownie.',
    handoverError: 'Szkic przekazania jest niedostępny. Odśwież kolejkę i spróbuj ponownie.',
    copied: 'Skopiowano tekst.',
    selected: 'Tekst jest zaznaczony. Skopiuj go do schowka.',
    replyTitle: 'Proponowana odpowiedź',
    handoverTitle: 'Przekazanie zmiany',
    handoverNotes: 'Notatki do przekazania zmiany',
    appendReply: 'Dołącz do mojej odpowiedzi',
    insertReply: 'Wstaw do odpowiedzi',
    copy: 'Kopiuj',
    dismiss: 'Zamknij szkic',
  },
};
