import type { Metadata, Viewport } from "next";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = { title: "Reading list", robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <main className="mx-auto max-w-[38rem] px-[1.1rem] pt-5 pb-16 lg:pt-12">
          <Nav />
          {children}
        </main>
      </body>
    </html>
  );
}
