import { useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { supportFaq } from '@cyris/contracts';
import { getSupportCopy, resolveSupportLocale } from './support-copy';
import styles from './support.module.css';

function searchable(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

interface Props {
  locale: string;
  onContact?: () => void;
}

export function SupportFaq({ locale, onContact }: Props) {
  const loc = resolveSupportLocale(locale);
  const copy = getSupportCopy(loc);
  const faqLang = loc === 'cs' ? 'cs' : 'en';
  const [query, setQuery] = useState('');
  const words = searchable(query).trim().split(/\s+/).filter(Boolean);
  const matches = supportFaq.filter((entry) => {
    const { question, answer } = entry[faqLang];
    const content = searchable(question + ' ' + answer);
    return words.every((word) => content.includes(word));
  });

  return (
    <section className={styles.faq} aria-labelledby="support-faq-heading">
      <h2 id="support-faq-heading">
        <BookOpen size={20} aria-hidden="true" />
        {copy.faqTitle}
      </h2>
      <label className={styles.search}>
        <span>{copy.faqSearchLabel}</span>
        <span className={styles.searchField}>
          <Search size={17} aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </span>
      </label>
      {matches.length === 0 ? (
        <div className={styles.noResults}>
          <p role="status">{copy.faqNoResults}</p>
          {onContact && (
            <button type="button" onClick={onContact}>
              {copy.contactSupport}
            </button>
          )}
        </div>
      ) : (
        matches.map((entry) => (
          <details key={entry.id} className={styles.question}>
            <summary>{entry[faqLang].question}</summary>
            <p>{entry[faqLang].answer}</p>
          </details>
        ))
      )}
    </section>
  );
}
