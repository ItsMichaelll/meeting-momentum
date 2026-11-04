import type { Metadata } from "next";
import { AuthGate } from "../components/auth-gate";

export const metadata: Metadata = { title: "Action items" };
export default function ActionItemsPage() {
  return (
    <AuthGate>
      <main id="main-content" className="page-width empty-page">
        <h1>Action items</h1>
      </main>
    </AuthGate>
  );
}
