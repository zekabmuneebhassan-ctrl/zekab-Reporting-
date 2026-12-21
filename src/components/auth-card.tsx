import { Avatar } from "@/components/avatar";
import { getBranding } from "@/lib/branding";

/** The centred card with the dashboard's name and logo, used before signing in. */
export async function AuthCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const brand = await getBranding();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gray-900 p-4">
      {/* Ambient gradient backdrop */}
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
      <div className="card relative z-10 w-full max-w-sm p-8">
        <div className="mb-6 text-center">
          <Avatar
            url={brand.logoUrl}
            label={brand.name}
            letters={1}
            className="mx-auto mb-3 h-11 w-11 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-lg font-bold text-white shadow-lg shadow-brand-900/30"
          />
          <h1 className="break-words text-lg font-semibold text-gray-900">
            {brand.name}
          </h1>
          {brand.subtitle && (
            <p className="text-sm text-gray-500">{brand.subtitle}</p>
          )}
          <p className="mt-1 text-sm text-gray-500">{title}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
