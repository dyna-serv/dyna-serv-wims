import Image from "next/image";

export function AuthBrand({ variant = "standard" }: { variant?: "standard" | "featured" }) {
  if (variant === "featured") {
    return (
      <div className="mb-6 flex flex-col items-center text-center">
        <Image src="/logo-hd.png" alt="" width={96} height={96} priority className="h-[72px] w-[72px] object-contain" />
        <p className="mt-3 font-label text-xs font-semibold tracking-[0.12em] text-text-secondary">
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
