import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import { getCanonicalAppUrl } from "@/lib/constants";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getCanonicalAppUrl()),
  title: "Kampung Inggris Fess",
  description: "Cerita apa yang belum sempat kamu sampaikan? Kirim cerita anonim seputar Kampung Inggris.",
  icons: {
    icon: [{ url: "/favicon.png", type: "image/png" }],
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
  openGraph: {
    title: "Kampung Inggris Fess",
    description: "Cerita apa yang belum sempat kamu sampaikan? Kirim cerita anonim seputar Kampung Inggris.",
    url: "/",
    siteName: "Kampung Inggris Fess",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Kampung Inggris Fess",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#DCEEFF",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${plusJakartaSans.variable} ${geistMono.variable} h-full`}>
      <body className="min-h-dvh bg-[#DCEEFF] text-[#182637] antialiased flex flex-col font-sans overflow-x-hidden selection:bg-[#2563EB] selection:text-[#FFFFFF]">
        {children}
      </body>
    </html>
  );
}
