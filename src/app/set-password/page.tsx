import { AuthCard } from "@/components/auth-card";
import { SetPasswordForm } from "./set-password-form";

export const dynamic = "force-dynamic";

export default function SetPasswordPage() {
  return (
    <AuthCard title="Choose your password">
      <SetPasswordForm />
    </AuthCard>
  );
}
