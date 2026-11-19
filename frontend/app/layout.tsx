import type { Metadata } from "next";
import Link from "next/link";
import { SiteNav } from "./components/site-nav";
import { UploadProvider } from "./components/upload-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meeting Momentum", template: "%s · Meeting Momentum" },
  description:
    "A shared space for your team’s meetings, notes, and action items.",
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'/%3E",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <UploadProvider>
          <header className="site-header">
            <div className="header-inner">
              <Link
                href="/"
                className="wordmark"
                aria-label="Meeting Momentum home"
              >
                <span>meeting</span>
                <span>momentum</span>
              </Link>
              <SiteNav />
            </div>
          </header>
          {children}
          <footer className="site-footer">Meeting Momentum</footer>
        </UploadProvider>
      </body>
    </html>
  );
}
