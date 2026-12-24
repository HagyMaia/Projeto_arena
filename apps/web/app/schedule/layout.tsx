import type { Metadata } from "next";

export const metadata: Metadata = { title: "Horários e reserva", description: "Escolha a quadra, o dia e o horário da sua reserva." };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
