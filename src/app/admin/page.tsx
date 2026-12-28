import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Admin Dashboard — Ayat-e-Karima Live Tasbih",
  description: "Mobile-friendly admin controls to bulk add tasbih or reset the live counter to zero.",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
