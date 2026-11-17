import type { Metadata } from "next";
import { AuthGate } from "../components/auth-gate";
import { ProfileContent } from "../components/profile-content";

export const metadata: Metadata = { title: "Your profile" };

export default function ProfilePage() {
  return (
    <AuthGate>
      <ProfileContent />
    </AuthGate>
  );
}
