import { LoginForm } from "./login-form";
import { AuthCard } from "@/components/auth-card";

export default function LoginPage() {
  return (
    <AuthCard title="Sign in to continue">
      <LoginForm />
    </AuthCard>
  );
}

// The name and logo can be changed at any time, so this is never built in advance.
export const dynamic = "force-dynamic";
