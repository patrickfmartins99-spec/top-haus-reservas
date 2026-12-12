import { currentUnit, otherUnit, otherUnitUrl } from '@/lib/domain/unit';

export function UnitSwitcher({ staff = false }: { staff?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-black/10 bg-[#f5f0eb] px-4 py-2 text-xs font-semibold text-[#3f281c] sm:px-8">
      <span>Unidade: {currentUnit}</span>
      {otherUnitUrl ? (
        <a
          href={`${otherUnitUrl}${staff ? '/entrar' : '/'}`}
          className="rounded-md underline underline-offset-2 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Acessar {otherUnit}
        </a>
      ) : null}
    </div>
  );
}
