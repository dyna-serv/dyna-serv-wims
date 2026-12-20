import Image from "next/image";

export function AuthBrand({ variant = "standard" }: { variant?: "standard" | "featured" }) {
  if (variant === "featured") {
    return (
      <div className="mb-6 flex flex-col items-center text-center">
        <span className="brand-logo-badge flex h-20 w-20 items-center justify-center rounded-full bg-white p-1">
          <Image src="/logo-hd.png" alt="" width={96} height={96} priority className="brand-logo-image h-[72px] w-[72px] object-contain" />
        </span>
        <p className="mt-3 font-label text-xs font-semibold tracking-[0.12em] text-text-secondary">
          DYNA-SERV GLOBAL CORPORATION
        </p>
      </div>
    );
  }

  return (
    <div className="mb-6 flex flex-col items-center text-center">
      <span className="brand-logo-badge flex h-[72px] w-[72px] items-center justify-center rounded-full bg-white p-1">
        <Image src="/logo-hd.png" alt="" width={96} height={96} priority className="brand-logo-image h-16 w-16 object-contain" />
      </span>
      <p className="mt-2 font-label text-sm font-semibold tracking-[0.08em] text-brand-navy">
        DYNA-SERV WIMS
      </p>
    </div>
  );
}
