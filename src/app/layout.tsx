import type { Metadata, Viewport } from "next";
import { Amiri, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const amiri = Amiri({
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
  variable: "--font-arabic",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

const SITE_URL = "https://ayat-e-karima-tasbih.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Ayat-e-Karima Live Tasbih",
  description:
    "Join together in reciting La ilaha illa anta subhanaka inni kuntu minaz-zalimin — live collective tasbih counter across all offices & devices.",
  openGraph: {
    title: "Ayat-e-Karima — Live Collective Tasbih",
    description:
      "Tap together in real time across all offices. Live global count, active reciters, and permanent personal tasbih count.",
    url: SITE_URL,
    siteName: "Ayat-e-Karima Live Tasbih",
    type: "website",
    images: [
      {
        url: `${SITE_URL}/preview.jpg`,
        secureUrl: `${SITE_URL}/preview.jpg`,
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "Ayat-e-Karima Live Collective Tasbih — La ilaha illa anta subhanaka inni kuntu minaz-zalimin",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Ayat-e-Karima — Live Collective Tasbih",
    description:
      "Tap together in real time across all offices. Live global count, active reciters, and permanent personal tasbih count.",
    images: [`${SITE_URL}/preview.jpg`],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#071a14" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${amiri.variable} ${jakarta.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
