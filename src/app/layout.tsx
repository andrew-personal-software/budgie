import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import { currentViewer } from "@/server/owner";
import "./globals.css";

const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-plex-mono" });

export const metadata: Metadata = { title: { default: "Budgie", template: "Budgie - %s" }, robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={plexMono.variable}>
      <body>
        <Nav signedIn={!!(await currentViewer())} />
        <main className="mx-auto max-w-[38rem] px-[1.1rem] pt-8 pb-16 lg:pt-12">{children}</main>
      </body>
    </html>
  );
}
