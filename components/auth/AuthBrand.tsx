import Image from "next/image";

export function AuthBrand({ variant = "standard" }: { variant?: "standard" | "featured" }) {
  if (variant === "featured") {
    return (
      <div className="mb-5 flex flex-col items-center text-center">
        <span className="brand-logo-badge flex h-16 w-16 items-center justify-center rounded-full bg-white p-1">
          <Image src="/logo-hd.png" alt="" width={96} height={96} priority className="brand-logo-image h-14 w-14 object-contain" />
        </span>
        <p className="mt-2 font-label text-xs font-medium text-text-secondary">
          Dyna-Serv Global Corporation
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
