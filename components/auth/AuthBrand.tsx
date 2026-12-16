import Image from "next/image";

export function AuthBrand({ variant = "standard" }: { variant?: "standard" | "featured" }) {
  if (variant === "featured") {
    return (
      <div className="mb-[clamp(24px,3.6vh,54px)] flex flex-col items-center text-center">
        <Image src="/logo-hd.png" alt="" width={192} height={192} priority className="h-[clamp(96px,9.6vh,144px)] w-[clamp(96px,9.6vh,144px)] object-contain" />
        <p className="mt-[clamp(12px,1.3vh,20px)] font-label text-[clamp(16px,1.6vh,24px)] font-semibold tracking-[0.16em] text-text-secondary">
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
