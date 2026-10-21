import Link from "next/link";
import { Icon } from "./components/icons";

export default function NotFound() {
  return (
    <main id="main-content" className="page-width empty-page">
      <h1>Page not found</h1>
      <Link className="button button-primary" href="/">
        Back to home
        <Icon name="arrow" size={18} />
      </Link>
    </main>
  );
}
