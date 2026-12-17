import type { Metadata } from 'next';
import { MaintenanceNotice } from '@/components/maintenance-notice';

export const metadata: Metadata = {
  title: 'Reservas em manutenção | Top Haus Navegantes',
  robots: { index: false, follow: false },
};

export default function MaintenancePage() {
  return <MaintenanceNotice />;
}
