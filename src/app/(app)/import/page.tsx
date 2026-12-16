import { requireImport } from "@/lib/auth";
import { getNetworks } from "@/lib/queries";
import { PageHeader } from "@/components/ui";
import { Importer } from "./importer";

export const dynamic = "force-dynamic";
// Reading and writing thousands of rows can take longer than the default limit.
export const maxDuration = 60;

export default async function ImportPage() {
  const user = await requireImport();
  const networks = await getNetworks();

  return (
    <div>
      <PageHeader
        title="Bulk import"
        subtitle="Update the dashboard from an Excel or CSV file"
      />
      <Importer
        accounts={networks.filter((n) => n.active).map((n) => n.name)}
        isAdmin={user.role === "admin"}
      />
    </div>
  );
}
