import { requireRole } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "./form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireRole(["admin"]);
  const branding = await getBranding();

  return (
    <div>
      <PageHeader
        title="Dashboard settings"
        subtitle="The name and logo everyone sees."
      />
      <SettingsForm {...branding} />
    </div>
  );
}
