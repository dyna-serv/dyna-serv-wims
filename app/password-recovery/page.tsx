import { PasswordRecoveryForm } from "./PasswordRecoveryForm";
import { AuthBrand } from "@/components/auth/AuthBrand";

export const dynamic = "force-dynamic";

export default function PasswordRecoveryPage() {
  return <main data-surface="office" className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
    <div className="w-full max-w-md">
      <AuthBrand />
      <PasswordRecoveryForm />
    </div>
  </main>;
}
