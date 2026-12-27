import { currentUnit } from '@/lib/domain/unit';
import CustomerReservationPage from '@/components/customer-reservation-page';

export default function NavegantesEntryPage() {
  return <CustomerReservationPage unit="Navegantes" apiPrefix={currentUnit === 'Piçarras' ? '/navegantes' : ''} />;
}
