import type { Metadata } from "next";
import { AuthForm } from "../components/auth-form";
import { AuthGate } from "../components/auth-gate";

export const metadata: Metadata = { title: "Sign in" };
export default function SignInPage() {
  return (
    <AuthGate guestOnly>
      <AuthForm mode="sign-in" />
    </AuthGate>
  );
}
