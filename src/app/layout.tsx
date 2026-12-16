import type { Metadata } from "next";
import "./globals.css";
import { getBranding } from "@/lib/branding";

export async function generateMetadata(): Promise<Metadata> {
  const { name, logoUrl } = await getBranding();
  return {
    title: name,
    description: "Revenue & ad-spend dashboard",
    ...(logoUrl ? { icons: { icon: logoUrl } } : {}),
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
