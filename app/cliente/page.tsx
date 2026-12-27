import { redirect } from 'next/navigation';
import { currentUnit } from '@/lib/domain/unit';

export default function LegacyCustomerEntryPage() {
  redirect(currentUnit === 'Navegantes' ? '/navegantes' : '/');
}
