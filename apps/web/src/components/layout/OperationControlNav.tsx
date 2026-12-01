'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useAuth} from '@/contexts/AuthContext';
import {usePreferences} from '@/contexts/PreferencesContext';
import {operationControlEvent,operationControlLinks} from '@/lib/operation-control-navigation';
import styles from './OperationControlNav.module.css';

export function OperationControlNav(){
  const pathname=usePathname();
  const access=useAuth();
  const {t}=usePreferences();
  const eventId=operationControlEvent(pathname);
  if(!eventId||access.loading)return null;
  const links=operationControlLinks(eventId,access);
  if(!links.length)return null;
  return <nav className={styles.nav} aria-label={t('workspace.excon.areas')}>
    {links.map(link=><Link key={link.href} href={link.href} prefetch={false}
      aria-current={pathname===link.href || (pathname==='/events/'+eventId+'/scenario'&&link.href.endsWith('/scenario/control'))?'page':undefined}>{t(link.label)}</Link>)}
  </nav>;
}
