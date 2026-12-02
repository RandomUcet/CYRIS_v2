'use client';
import {useParams} from 'next/navigation';
import {AppShell} from '@/components/layout/AppShell';
import {LoadingState,ErrorState} from '@/components/common/StateViews';
import {OperationalHoldsPanel} from '@/components/admin/OperationalHoldsPanel';
import {ModuleAvailabilityPanel} from '@/components/admin/ModuleAvailabilityPanel';
import {useAuth} from '@/contexts/AuthContext';
import {usePreferences} from '@/contexts/PreferencesContext';
import {useEvent} from '@/contexts/EventContext';
import styles from '@/components/admin/ModuleAvailability.module.css';

export default function OperationAvailabilityPage(){
 const {eventId}=useParams<{eventId:string}>();
 const {isPlatformAdmin,viewAs,loading,hasPermission,currentUser}=useAuth();
 const {t}=usePreferences();
 const {events}=useEvent();
 if(loading)return <AppShell><LoadingState/></AppShell>;
 if(viewAs||!isPlatformAdmin||!hasPermission('scenario.manage',eventId))return <AppShell><ErrorState message={t('workspace.intel.denied')}/></AppShell>;
 const event=events.find(row=>row.id===eventId);
 return <AppShell breadcrumbs={[{label:t('workspace.excon.title'),href:'/events/'+eventId+'/excon'},{label:t('control.availability')}]}>
  <div className={styles.page} key={eventId+':'+currentUser?.user.id}>
   <header className={styles.pageHeader}><h1>{t('control.availability')}</h1>{event&&<p>{event.name}</p>}</header>
   <div className={styles.availabilityGrid}>
    <OperationalHoldsPanel eventId={eventId}/>
    <div className={styles.availabilityColumn}><ModuleAvailabilityPanel eventId={eventId}/></div>
   </div>
  </div>
 </AppShell>;
}
