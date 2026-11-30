import type { Metadata } from "next";
import Link from "next/link";
import { appearanceBootstrap } from "./lib/appearance";
import { SiteNav } from "./components/site-nav";
import { UploadProvider } from "./components/upload-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meeting Momentum", template: "%s · Meeting Momentum" },
  description:
    "A shared space for your team’s meetings, notes, and action items.",
  icons: {
    icon: [
      { url: "/brand/meeting-momentum-icon-light.svg", type: "image/svg+xml" },
      {
        url: "/brand/meeting-momentum-icon-dark.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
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
                <span className="wordmark-art" aria-hidden="true" />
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
