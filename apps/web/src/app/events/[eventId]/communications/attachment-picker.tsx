import { useState, type RefObject } from 'react';
import type { CommunicationAttachableResource } from '@cyris/contracts';
import type { getCommunicationsCopy } from './communications-copy';
import styles from './communications.module.css';

type Props = {
  resources: CommunicationAttachableResource[];
  selected: string[];
  copy: ReturnType<typeof getCommunicationsCopy>;
  selectRef: RefObject<HTMLSelectElement>;
  disabled: boolean;
  onSelect: (id: string) => void;
};

const fold = (text: string) => text.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().replace(/ł/g, 'l');

export function CommunicationAttachmentPicker({ resources, selected, copy, selectRef, disabled, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  const matches = resources.filter(resource => {
    const label = fold(`${resource.label} ${resource.resourceType}`);
    return !selected.includes(resource.id) && terms.every(term => label.includes(term));
  });
  return (
    <div>
      <label className={styles.field}>
        {copy.searchRecentLinks}
        <input type="search" value={query} maxLength={120} disabled={disabled}
          onChange={event => setQuery(event.target.value)} />
      </label>
      <label className={styles.field}>
        {copy.linkedRecordsLabel}
        <select ref={selectRef} value="" disabled={disabled}
          onChange={event => {
            const id = event.target.value;
            if (matches.some(resource => resource.id === id)) onSelect(id);
          }}>
          <option value="">{copy.addLinkPlaceholder}</option>
          {matches.map(resource => (
            <option key={resource.id} value={resource.id}>[{resource.resourceType}] {resource.label}</option>
          ))}
        </select>
      </label>
      {terms.length > 0 && matches.length === 0 && <p role="status">{copy.noRecentLinks}</p>}
    </div>
  );
}
