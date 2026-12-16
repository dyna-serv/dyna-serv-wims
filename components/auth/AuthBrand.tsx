import Image from "next/image";

export function AuthBrand({ variant = "standard" }: { variant?: "standard" | "featured" }) {
  if (variant === "featured") {
    return (
      <div className="mb-6 flex flex-col items-center text-center sm:mb-[clamp(24px,3.6vw,54px)]">
        <Image src="/logo-hd.png" alt="" width={192} height={192} priority className="h-24 w-24 object-contain sm:h-36 sm:w-36" />
        <p className="mt-2 font-label text-base font-semibold tracking-[0.12em] text-text-secondary sm:mt-3 sm:text-2xl sm:tracking-[0.16em]">
          DYNA-SERV GLOBAL CORPORATION
        </p>
      </div>
    );
  }

  return (
    <div className="mb-6 flex flex-col items-center text-center">
      <Image src="/logo-hd.png" alt="" width={96} height={96} priority className="h-16 w-16 object-contain" />
      <p className="mt-2 font-label text-sm font-semibold tracking-[0.08em] text-brand-navy">
        DYNA-SERV WIMS
      </p>
    </div>
  );
}
