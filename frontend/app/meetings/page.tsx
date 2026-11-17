import type { Metadata } from "next";
import { AuthGate } from "../components/auth-gate";
import { MeetingsContent } from "../components/meetings-content";

export const metadata: Metadata = { title: "Meetings" };
export default function MeetingsPage() {
  return (
    <AuthGate>
      <MeetingsContent />
    </AuthGate>
  );
}
