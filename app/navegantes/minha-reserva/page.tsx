import CustomerLookupPage from '@/components/customer-lookup-page';
import { currentUnit } from '@/lib/domain/unit';

export default function NavegantesLookupPage() {
  return (
    <CustomerLookupPage
      unit="Navegantes"
      apiPrefix={currentUnit === 'Piçarras' ? '/navegantes' : ''}
    />
  );
}
