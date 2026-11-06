import type { Metadata } from "next";
import { AuthForm } from "../components/auth-form";
import { AuthGate } from "../components/auth-gate";

export const metadata: Metadata = { title: "Create account" };
export default function RegisterPage() {
  return (
    <AuthGate guestOnly>
      <AuthForm mode="register" />
    </AuthGate>
  );
}
