import type { AfterActionReviewResponse } from '@cyris/contracts';

type ReviewStatus = AfterActionReviewResponse['status'];
type Labels = Record<ReviewStatus | 'UNKNOWN', string>;

const labels = {
  cs: { DRAFT: 'Koncept', ACTIVE: 'Probíhá', LOCKED: 'Uzamčeno', PUBLISHED: 'Zveřejněno', UNKNOWN: 'Stav není znám' },
  en: { DRAFT: 'Draft', ACTIVE: 'In progress', LOCKED: 'Locked', PUBLISHED: 'Published', UNKNOWN: 'Status unknown' },
  de: { DRAFT: 'Entwurf', ACTIVE: 'Läuft', LOCKED: 'Gesperrt', PUBLISHED: 'Veröffentlicht', UNKNOWN: 'Status unbekannt' },
  pl: { DRAFT: 'Szkic', ACTIVE: 'W toku', LOCKED: 'Zablokowano', PUBLISHED: 'Opublikowano', UNKNOWN: 'Stan nieznany' },
} satisfies Record<'cs' | 'en' | 'de' | 'pl', Labels>;

export function reviewStatusLabel(locale: string, value: unknown): string {
  const copy = locale === 'cs' || locale === 'de' || locale === 'pl' ? labels[locale] : labels.en;
  switch (value) {
    case 'DRAFT':
    case 'ACTIVE':
    case 'LOCKED':
    case 'PUBLISHED':
      return copy[value];
    default:
      return copy.UNKNOWN;
  }
}
