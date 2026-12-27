import { redirect } from 'next/navigation';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';

export default function NavegantesEntryPage() {
  if (currentUnit === 'Navegantes') redirect('/cliente');
  redirect(otherUnitUrl ? `${otherUnitUrl}/cliente` : '/');
}
