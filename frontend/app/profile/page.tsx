import type { Metadata } from "next";
import { ProfileContent } from "../components/profile-content";

export const metadata: Metadata = { title: "Your profile" };

export default function ProfilePage() {
  return <ProfileContent />;
}
