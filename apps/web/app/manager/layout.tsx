import type { Metadata } from "next";

export const metadata: Metadata = { title: "Painel da arena", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
