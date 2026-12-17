import type { Metadata } from 'next';
import { MaintenanceNotice } from '@/components/maintenance-notice';

export const metadata: Metadata = {
  title: 'Painel em manutenção | Top Haus Navegantes',
  robots: { index: false, follow: false },
};

export default function StaffMaintenancePage() {
  return <MaintenanceNotice staff />;
}
