type LabSearchFields = { analysisNumber?: string | null; analysisType?: string | null; purpose?: string | null };

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l');

export function labSearchTerms(query: string) {
  return fold(query).trim().split(/\s+/).filter(Boolean);
}

export function matchesLabSearch(row: LabSearchFields, terms: readonly string[]) {
  if (terms.length === 0) return true;
  const fields = [row.analysisNumber, row.analysisType, row.purpose].filter((value): value is string => Boolean(value)).map(fold);
  return terms.every((term) => fields.some((field) => field.includes(term)));
}
