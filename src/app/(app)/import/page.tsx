import { requireRole } from "@/lib/auth";
import { getApps, getNetworks } from "@/lib/queries";
import { PageHeader } from "@/components/ui";
import { CsvImporter } from "./importer";
import { WorkbookImporter } from "./workbook-importer";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await requireRole(["admin", "editor"]);
  const [apps, networks] = await Promise.all([getApps(), getNetworks()]);
  const networkName = new Map(networks.map((n) => [n.id, n.name]));

  return (
    <div>
      <PageHeader
        title="Bulk import"
        subtitle="Upload an Excel workbook, or paste a CSV, to add daily metrics"
      />
      <WorkbookImporter />
      <CsvImporter
        apps={apps.map((a) => ({
          id: a.id,
          name: a.name,
          network: networkName.get(a.network_id) ?? "",
        }))}
        accounts={networks.map((n) => n.name)}
        isAdmin={user.role === "admin"}
      />
    </div>
  );
}
