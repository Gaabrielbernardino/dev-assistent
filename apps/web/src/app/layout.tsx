import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dev Assistant",
  description: "Assistente de mesa por voz para controlar agentes de código",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
