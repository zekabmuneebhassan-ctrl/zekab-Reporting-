import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ProfileForms } from "./forms";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await requireUser();

  return (
    <div>
      <PageHeader title="My profile" subtitle="Your name, picture and password." />
      <ProfileForms
        name={user.name ?? ""}
        email={user.email ?? ""}
        avatarUrl={user.avatarUrl}
      />
    </div>
  );
}
