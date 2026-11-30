"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  confirmSignUp,
  resendSignUpCode,
  signIn,
  signUp,
} from "aws-amplify/auth";
import { configureAuth } from "../lib/auth";
import { SuccessNotice } from "./success-notice";

type Mode = "sign-in" | "register";

function message(error: unknown) {
  if (error instanceof Error) {
    if (
      error.name === "NotAuthorizedException" ||
      error.name === "UserNotFoundException"
    )
      return "The email or password didn't match. Please try again.";
    if (error.name === "UsernameExistsException")
      return "An account with this email already exists. Try signing in instead.";
    if (error.name === "CodeMismatchException")
      return "That code doesn't match. Please check it and try again.";
    if (error.name === "ExpiredCodeException")
      return "That code has expired. Request a new one below.";
    if (
      error.name === "LimitExceededException" ||
      error.name === "TooManyRequestsException"
    )
      return "Too many attempts. Please wait a moment and try again.";
    if (error.name === "CodeDeliveryFailureException")
      return "We couldn't send your confirmation code. Please try again.";
    if (error.name === "NetworkError" || error.name === "TypeError")
      return "We couldn't connect. Check your internet connection and try again.";
    if (error.name === "InvalidPasswordException")
      return "Your password doesn't meet the requirements below.";
    if (error.message.includes("not configured")) return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [complete, setComplete] = useState(false);
  const [pending, setPending] = useState(false);
  const operation = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      operation.current?.abort();
      operation.current = null;
    },
    [mode],
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [codeSent, setCodeSent] = useState(true);
  const codeField = useRef<HTMLInputElement>(null);
  const completedHeading = useRef<HTMLHeadingElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const returningToSignIn = useRef(false);
  useEffect(() => {
    if (complete) completedHeading.current?.focus();
    else if (confirming) codeField.current?.focus();
    else if (returningToSignIn.current) {
      returningToSignIn.current = false;
      passwordField.current?.focus();
    }
  }, [confirming, complete]);

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await configureAuth();
      if (!request.signal.aborted) await action(request.signal);
    } catch (err) {
      if (!request.signal.aborted) setError(message(err));
    } finally {
      if (operation.current === request) {
        operation.current = null;
        setPending(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (confirming) {
      if (!code.trim())
        errors.code = "Enter the confirmation code from your email.";
    } else {
      if (mode === "register" && !name.trim()) errors.name = "Enter your name.";
      if (!email.trim()) errors.email = "Enter your email address.";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
        errors.email = "Enter a valid email address, like you@example.com.";
      if (!password) errors.password = "Enter your password.";
      else if (
        mode === "register" &&
        (password.length < 6 ||
          !/[a-z]/.test(password) ||
          !/[A-Z]/.test(password) ||
          !/[0-9]/.test(password) ||
          !/[^A-Za-z0-9\s]/.test(password))
      )
        errors.password =
          "Use at least 6 characters with an uppercase letter, lowercase letter, number, and symbol.";
    }
    setFieldErrors(errors);
    setError("");
    if (Object.keys(errors).length) {
      const form = event.currentTarget;
      requestAnimationFrame(() =>
        form.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    void run(async (signal) => {
      const username = email.trim();
      if (confirming) {
        const result = await confirmSignUp({
          username,
          confirmationCode: code.trim(),
        });
        if (signal.aborted) return;
        if (!result.isSignUpComplete)
          throw new Error("Confirmation incomplete");
        setComplete(true);
        setPassword("");
      } else if (mode === "register") {
        const result = await signUp({
          username,
          password,
          options: { userAttributes: { name: name.trim(), email: username } },
        });
        if (signal.aborted) return;
        setPassword("");
        if (result.nextStep.signUpStep === "CONFIRM_SIGN_UP")
          setConfirming(true);
        else if (result.isSignUpComplete) setComplete(true);
        else throw new Error("Unexpected signup step");
      } else {
        const result = await signIn({ username, password });
        if (signal.aborted) return;
        if (result.isSignedIn) {
          window.dispatchEvent(new Event("auth-change"));
          router.push("/meetings/");
        } else if (result.nextStep.signInStep === "CONFIRM_SIGN_UP") {
          setPassword("");
          setCodeSent(false);
          setConfirming(true);
        } else {
          setError(
            "Your account requires another sign-in step. Contact your administrator for access.",
          );
        }
      }
    });
  }

  const title = complete
    ? "You're all set!"
    : confirming
      ? "Check your inbox!"
      : mode === "register"
        ? "Welcome!"
        : "Welcome back!";
  const intro = complete
    ? null
    : confirming
      ? codeSent
        ? `We sent a confirmation code to ${email}. Enter it now to complete your registration.`
        : `Your account needs email confirmation. Enter the code sent to ${email}, or request a new one.`
      : mode === "register"
        ? "Create an account today to start organizing your meetings and tracking your action items."
        : null;
  return (
    <main id="main-content" className="auth-page page-width">
      <div className="auth-intro">
        <span className="auth-kicker">MEETING MOMENTUM</span>
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
        <div className="auth-intro-line" aria-hidden="true" />
      </div>
      <section className="auth-card" aria-label={title}>
        {complete ? (
          <>
            <div className="auth-success-icon" aria-hidden="true">
              ✓
            </div>
            <h2 ref={completedHeading} tabIndex={-1}>
              Registration complete
            </h2>
            {mode === "sign-in" ? (
              <button
                type="button"
                className="button button-primary auth-submit"
                onClick={() => {
                  returningToSignIn.current = true;
                  setCode("");
                  setComplete(false);
                  setConfirming(false);
                }}
              >
                Continue to sign in <span aria-hidden="true">→</span>
              </button>
            ) : (
              <Link
                className="button button-primary auth-submit"
                href="/sign-in/"
              >
                Continue to sign in <span aria-hidden="true">→</span>
              </Link>
            )}
          </>
        ) : (
          <>
            <h2>
              {confirming
                ? "Confirm your email"
                : mode === "register"
                  ? "Create an account"
                  : "Sign in"}
            </h2>
            {!confirming && (
              <p className="auth-card-copy">
                {mode === "register"
                  ? "Already a member?"
                  : "Not a member yet?"}{" "}
                <Link
                  className="auth-text-link"
                  href={mode === "register" ? "/sign-in/" : "/register/"}
                  onNavigate={() => operation.current?.abort()}
                >
                  {mode === "register" ? "Sign in" : "Create an account"}
                </Link>
              </p>
            )}
            <form onSubmit={submit} className="auth-form" noValidate>
              {mode === "register" && !confirming && (
                <div className="auth-field">
                  <label htmlFor="name">Name</label>
                  <input
                    id="name"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    aria-invalid={!!fieldErrors.name}
                    aria-describedby={
                      fieldErrors.name ? "name-error" : undefined
                    }
                  />
                  {fieldErrors.name && (
                    <p
                      id="name-error"
                      className="auth-field-error"
                      role="alert"
                    >
                      {fieldErrors.name}
                    </p>
                  )}
                </div>
              )}
              {!confirming && (
                <div className="auth-field">
                  <label htmlFor="email">Email address</label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    aria-invalid={!!fieldErrors.email}
                    aria-describedby={
                      fieldErrors.email ? "email-error" : undefined
                    }
                  />
                  {fieldErrors.email && (
                    <p
                      id="email-error"
                      className="auth-field-error"
                      role="alert"
                    >
                      {fieldErrors.email}
                    </p>
                  )}
                </div>
              )}
              {confirming ? (
                <div className="auth-field">
                  <label htmlFor="code">Confirmation code</label>
                  <input
                    id="code"
                    ref={codeField}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter your code"
                    aria-invalid={!!fieldErrors.code}
                    aria-describedby={
                      fieldErrors.code ? "code-error" : undefined
                    }
                  />
                  {fieldErrors.code && (
                    <p
                      id="code-error"
                      className="auth-field-error"
                      role="alert"
                    >
                      {fieldErrors.code}
                    </p>
                  )}
                </div>
              ) : (
                <div className="auth-field">
                  <label htmlFor="password">Password</label>
                  <input
                    id="password"
                    ref={passwordField}
                    type="password"
                    autoComplete={
                      mode === "register" ? "new-password" : "current-password"
                    }
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    aria-invalid={!!fieldErrors.password}
                    aria-describedby={
                      fieldErrors.password
                        ? "password-error"
                        : mode === "register"
                          ? "password-hint"
                          : undefined
                    }
                  />
                  {fieldErrors.password && (
                    <p
                      id="password-error"
                      className="auth-field-error"
                      role="alert"
                    >
                      {fieldErrors.password}
                    </p>
                  )}
                  {mode === "register" && (
                    <p id="password-hint" className="auth-hint">
                      Password must be at least 6 characters long, including an
                      uppercase letter, a lowercase letter, a number, and a
                      special character.
                    </p>
                  )}
                </div>
              )}
              {error && (
                <p className="auth-alert" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <SuccessNotice
                  title="Code sent"
                  description={notice}
                  onDismiss={() => setNotice("")}
                />
              )}
              <button
                className="button button-primary auth-submit"
                disabled={pending}
                type="submit"
              >
                {pending
                  ? "Please wait…"
                  : confirming
                    ? "Confirm email"
                    : mode === "register"
                      ? "Create account"
                      : "Sign in"}
                <span aria-hidden="true">→</span>
              </button>
            </form>
            {confirming && (
              <p className="auth-resend">
                Didn’t get a code?{" "}
                <button
                  disabled={pending}
                  type="button"
                  onClick={() =>
                    void run(async (signal) => {
                      await resendSignUpCode({ username: email.trim() });
                      if (signal.aborted) return;
                      setCodeSent(true);
                      setNotice(
                        "A new code is on its way. Check your inbox and spam folder.",
                      );
                    })
                  }
                >
                  Resend code
                </button>
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
