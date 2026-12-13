type CaseSearchFields = { caseNumber?: string | null; title: string; summary?: string | null };

function fold(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l');
}

export function caseSearchTerms(query: string) {
  return fold(query).trim().split(/\s+/).filter(Boolean);
}

export function matchesCaseSearch(record: CaseSearchFields, terms: readonly string[]) {
  if (!terms.length) return true;
  const fields = [record.caseNumber, record.title, record.summary].filter((value): value is string => Boolean(value)).map(fold);
  return terms.every(term => fields.some(field => field.includes(term)));
}
