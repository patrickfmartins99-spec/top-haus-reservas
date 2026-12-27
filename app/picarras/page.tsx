import { redirect } from 'next/navigation';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';

export default function PicarrasEntryPage() {
  if (currentUnit === 'Piçarras') redirect('/cliente');
  redirect(otherUnitUrl ? `${otherUnitUrl}/cliente` : '/');
}
