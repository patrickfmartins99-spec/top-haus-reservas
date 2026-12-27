import { redirect } from 'next/navigation';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';
import CustomerReservationPage from '@/components/customer-reservation-page';

export default function PicarrasEntryPage() {
  if (currentUnit === 'Piçarras') return <CustomerReservationPage />;
  redirect(otherUnitUrl ? `${otherUnitUrl}/picarras` : '/');
}
