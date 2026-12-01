import { EventServiceAvailability } from '@/components/layout/EventServiceAvailability';
import { EventOperationalHoldNotice } from '@/components/layout/EventOperationalHoldNotice';

export default function EventLayout({ children, params }: { children: React.ReactNode; params: { eventId: string } }) {
  return <EventOperationalHoldNotice key={params.eventId} eventId={params.eventId}><EventServiceAvailability eventId={params.eventId}>{children}</EventServiceAvailability></EventOperationalHoldNotice>;
}
