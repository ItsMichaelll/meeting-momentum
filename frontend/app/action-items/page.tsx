import type { Metadata } from "next";
import { ActionItemsContent } from "../components/action-items-content";

export const metadata: Metadata = { title: "Action items" };
export default function ActionItemsPage() {
  return <ActionItemsContent />;
}
