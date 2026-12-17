import { requireUser } from "@/lib/auth";
import { Nav } from "@/components/nav";
import { getBranding } from "@/lib/branding";
import { UnsavedGuard } from "@/components/unsaved-guard";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const brand = await getBranding();

  return (
    <div className="flex min-h-screen">
      <Nav
        role={user.role}
        email={user.email}
        canImport={user.canImport}
        name={user.name}
        avatarUrl={user.avatarUrl}
        brand={brand}
      />
      <main className="flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-7xl p-6 lg:p-8">{children}</div>
      </main>
      <UnsavedGuard />
    </div>
  );
}
