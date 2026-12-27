'use client';

import { useEffect } from 'react';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';

export function UnitSwitcher({ staff = false, unit = currentUnit }: { staff?: boolean; unit?: 'Piçarras' | 'Navegantes' }) {
  const mainSite = currentUnit === 'Piçarras' ? '' : otherUnitUrl;
  const selectionUrl = staff ? `${mainSite}/colaborador?trocar=1` : `${mainSite}/`;

  useEffect(() => {
    if (!staff) return;
    try {
      window.localStorage.setItem(
        'tophaus.reservas.unidade.equipe',
        currentUnit,
      );
    } catch {
      // O painel segue disponível mesmo com armazenamento local bloqueado.
    }
  }, [staff]);

  function confirmChange(event: React.MouseEvent<HTMLAnchorElement>) {
    const unsaved = document.querySelector(
      'form[data-reservation-form="true"][data-dirty="true"]',
    );
    if (
      unsaved &&
      !window.confirm(
        'Os dados desta reserva ainda não foram salvos. Deseja trocar de unidade?',
      )
    ) {
      event.preventDefault();
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-black/10 bg-[#f5f0eb] px-4 py-2 text-sm font-semibold text-[#3f281c] sm:px-8">
      <span>
        Unidade: <strong className="font-extrabold">{unit}</strong>
      </span>
      <a
        href={selectionUrl}
        onClick={confirmChange}
        className="flex min-h-10 items-center rounded-lg border border-[#8b6b54] px-3 font-bold hover:bg-[#eadccf] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Alterar unidade
      </a>
    </div>
  );
}
