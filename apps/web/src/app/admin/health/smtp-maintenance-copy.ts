import type { SmtpDiagnostic, SupportedLocale } from '@cyris/contracts';

type SmtpCopy = {
  verify: string;
  send: string;
  sending: string;
  destination: string;
  cooldown: string;
  failed: string;
  result: string;
  capture: string;
  notificationsEnabled: string;
  notificationsDisabled: string;
  queue: string;
  queuePeriod: string;
  queueLabels: Record<'queued' | 'active' | 'accepted' | 'failed' | 'skipped' | 'unknown', string>;
  states: Record<SmtpDiagnostic['status'], string>;
  reasons: Record<NonNullable<SmtpDiagnostic['reason']>, string>;
};

export const smtpMaintenanceCopy = {
  cs: {
    verify: 'Ověřit připojení SMTP',
    send: 'Odeslat zkušební e-mail',
    sending: 'Probíhá kontrola SMTP…',
    destination: 'Zkušební zpráva se odešle do schránky nastavené správcem serveru.',
    cooldown: 'Zkušební zprávu lze odeslat jednou za minutu.',
    failed: 'Kontrolu SMTP se nepodařilo spustit.',
    result: 'Výsledek kontroly SMTP',
    capture: 'Místní zachytávání zpráv',
    notificationsEnabled: 'E-mailová oznámení jsou zapnutá.',
    notificationsDisabled: 'E-mailová oznámení jsou vypnutá.',
    queue: 'Stav e-mailové fronty',
    queuePeriod: 'Oznámení za posledních 24 hodin',
    queueLabels: { queued: 'Čeká', active: 'Zpracovává se', accepted: 'Přijato serverem', failed: 'Selhalo', skipped: 'Vynecháno', unknown: 'Příjem neznámý' },
    states: {
      disabled: 'SMTP je vypnuté.',
      connected: 'Připojení k serveru SMTP bylo ověřeno.',
      accepted: 'Server SMTP přijal zkušební zprávu. Ověřte příjem ve zkušební schránce.',
      failed: 'Kontrola SMTP se nezdařila.',
    },
    reasons: {
      test_recipient_missing: 'Nastavte na serveru adresu zkušební schránky.',
      dns: 'Ověřte název serveru SMTP a nastavení DNS.',
      connection: 'Ověřte dostupnost a port serveru SMTP z prostředí CYRIS.',
      timeout: 'Server SMTP neodpověděl včas.',
      tls: 'Ověřte typ připojení TLS, název serveru a důvěryhodnost certifikátu.',
      authentication: 'Ověřte přihlašovací údaje a podporu ověřování na serveru SMTP.',
      rejected: 'Server SMTP požadavek odmítl. Zkontrolujte pravidla serveru a povoleného odesílatele.',
      unavailable: 'Podívejte se na stav serveru SMTP a protokol API.',
    },
  },
  en: {
    verify: 'Verify SMTP connection',
    send: 'Send test email',
    sending: 'Checking SMTP…',
    destination: 'The test message goes to the mailbox configured by the server administrator.',
    cooldown: 'You can send one test message per minute.',
    failed: 'The SMTP check could not start.',
    result: 'SMTP check result',
    capture: 'Local mail capture',
    notificationsEnabled: 'Email notifications are enabled.',
    notificationsDisabled: 'Email notifications are disabled.',
    queue: 'Email queue status',
    queuePeriod: 'Notifications in the last 24 hours',
    queueLabels: { queued: 'Queued', active: 'In progress', accepted: 'Accepted by relay', failed: 'Failed', skipped: 'Skipped', unknown: 'Acceptance unknown' },
    states: {
      disabled: 'SMTP is disabled.',
      connected: 'The connection to the SMTP relay was verified.',
      accepted: 'The relay accepted the test message. Check the test mailbox for delivery.',
      failed: 'The SMTP check failed.',
    },
    reasons: {
      test_recipient_missing: 'Configure a test mailbox address on the server.',
      dns: 'Check the SMTP hostname and DNS configuration.',
      connection: 'Check the relay port and reachability from CYRIS.',
      timeout: 'The relay did not respond within the time limit.',
      tls: 'Check the TLS mode, hostname and certificate trust.',
      authentication: 'Check the relay credentials and authentication policy.',
      rejected: 'The relay rejected the request. Check relay policy and the authorized sender.',
      unavailable: 'Check the relay status and API log.',
    },
  },
  de: {
    verify: 'SMTP-Verbindung prüfen',
    send: 'Test-E-Mail senden',
    sending: 'SMTP wird geprüft…',
    destination: 'Die Testnachricht geht an das vom Serveradministrator konfigurierte Postfach.',
    cooldown: 'Pro Minute kann eine Testnachricht gesendet werden.',
    failed: 'Die SMTP-Prüfung konnte nicht gestartet werden.',
    result: 'Ergebnis der SMTP-Prüfung',
    capture: 'Lokaler E-Mail-Empfang',
    notificationsEnabled: 'E-Mail-Benachrichtigungen sind aktiviert.',
    notificationsDisabled: 'E-Mail-Benachrichtigungen sind deaktiviert.',
    queue: 'Status der E-Mail-Warteschlange',
    queuePeriod: 'Benachrichtigungen der letzten 24 Stunden',
    queueLabels: { queued: 'Wartend', active: 'In Bearbeitung', accepted: 'Vom Relay angenommen', failed: 'Fehlgeschlagen', skipped: 'Übersprungen', unknown: 'Annahme unbekannt' },
    states: {
      disabled: 'SMTP ist deaktiviert.',
      connected: 'Die Verbindung zum SMTP-Relay wurde geprüft.',
      accepted: 'Das Relay hat die Testnachricht angenommen. Prüfen Sie das Testpostfach.',
      failed: 'Die SMTP-Prüfung ist fehlgeschlagen.',
    },
    reasons: {
      test_recipient_missing: 'Konfigurieren Sie auf dem Server eine Adresse für das Testpostfach.',
      dns: 'Prüfen Sie den SMTP-Hostnamen und die DNS-Konfiguration.',
      connection: 'Prüfen Sie den Relay-Port und die Erreichbarkeit von CYRIS aus.',
      timeout: 'Das Relay hat nicht innerhalb der Frist geantwortet.',
      tls: 'Prüfen Sie den TLS-Modus, den Hostnamen und die Vertrauenswürdigkeit des Zertifikats.',
      authentication: 'Prüfen Sie die Anmeldedaten und die Authentifizierungsrichtlinie des Relays.',
      rejected: 'Das Relay hat die Anfrage abgelehnt. Prüfen Sie seine Richtlinie und den zugelassenen Absender.',
      unavailable: 'Prüfen Sie den Relay-Status und das API-Protokoll.',
    },
  },
  pl: {
    verify: 'Sprawdź połączenie SMTP',
    send: 'Wyślij e-mail testowy',
    sending: 'Sprawdzanie SMTP…',
    destination: 'Wiadomość testowa trafi do skrzynki skonfigurowanej przez administratora serwera.',
    cooldown: 'Można wysłać jedną wiadomość testową na minutę.',
    failed: 'Nie udało się uruchomić sprawdzania SMTP.',
    result: 'Wynik sprawdzania SMTP',
    capture: 'Lokalne przechwytywanie poczty',
    notificationsEnabled: 'Powiadomienia e-mail są włączone.',
    notificationsDisabled: 'Powiadomienia e-mail są wyłączone.',
    queue: 'Stan kolejki e-mail',
    queuePeriod: 'Powiadomienia z ostatnich 24 godzin',
    queueLabels: { queued: 'W kolejce', active: 'W toku', accepted: 'Przyjęte przez serwer', failed: 'Nieudane', skipped: 'Pominięte', unknown: 'Przyjęcie nieznane' },
    states: {
      disabled: 'SMTP jest wyłączone.',
      connected: 'Połączenie z serwerem SMTP zostało zweryfikowane.',
      accepted: 'Serwer SMTP przyjął wiadomość testową. Sprawdź skrzynkę testową.',
      failed: 'Sprawdzanie SMTP nie powiodło się.',
    },
    reasons: {
      test_recipient_missing: 'Ustaw adres skrzynki testowej na serwerze.',
      dns: 'Sprawdź nazwę hosta SMTP i konfigurację DNS.',
      connection: 'Sprawdź port i dostępność serwera SMTP z CYRIS.',
      timeout: 'Serwer SMTP nie odpowiedział w wyznaczonym czasie.',
      tls: 'Sprawdź tryb TLS, nazwę hosta i zaufanie do certyfikatu.',
      authentication: 'Sprawdź dane logowania i zasady uwierzytelniania serwera SMTP.',
      rejected: 'Serwer SMTP odrzucił żądanie. Sprawdź zasady serwera i dozwolonego nadawcę.',
      unavailable: 'Sprawdź stan serwera SMTP i dziennik API.',
    },
  },
} satisfies Record<SupportedLocale, SmtpCopy>;
