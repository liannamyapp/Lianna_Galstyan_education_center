import Link from "next/link";

export function Logo({ href, name, tagline, light = true }: { href: string; name: string; tagline?: string; light?: boolean }) {
  return (
    <Link href={href} className={`flex items-center gap-2.5 no-underline sm:gap-3 ${light ? "text-white" : "text-navy-900"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={light ? "/logo-emblem.svg" : "/logo-emblem-light.svg"} alt="" width={84} height={46} className="h-[38px] w-auto flex-none sm:h-[46px]" />
      <span className="flex flex-col leading-tight">
        <span className="whitespace-nowrap font-serif text-[17px] font-bold tracking-[0.05em] sm:text-[19px] sm:tracking-[0.06em]">{name}</span>
        {tagline ? <span className={`whitespace-nowrap text-[10px] tracking-[0.04em] uppercase min-[380px]:tracking-[0.1em] sm:text-[11px] sm:tracking-[0.14em] ${light ? "text-[#b9c4d4]" : "text-muted"}`}>{tagline}</span> : null}
      </span>
    </Link>
  );
}
