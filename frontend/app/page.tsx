import Link from "next/link";
import { HeroArt } from "./components/hero-art";
import { Icon } from "./components/icons";

export default function Home() {
  return (
    <main id="main-content">
      <section className="hero page-width" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">
            A home for your
            <br />
            team’s <em>meetings.</em>
          </h1>
          <div className="hero-actions">
            <Link className="button button-primary" href="/meetings/">
              View meetings
              <Icon name="arrow" size={19} />
            </Link>
            <Link className="button button-quiet" href="/action-items/">
              Action items
              <Icon name="arrow" size={18} />
            </Link>
          </div>
        </div>
        <HeroArt />
      </section>
      <section
        className="thoughtful-section page-width"
        aria-labelledby="thoughtful-title"
      >
        <div className="thoughtful-copy">
          <h2 id="thoughtful-title">What’s in a meeting?</h2>
          <p>
            An agenda, a record of the discussion, and the tasks that come out
            of it.
          </p>
        </div>
        <div className="thoughtful-steps">
          <div>
            <span className="step-number">01</span>
            <div>
              <h3>Agenda</h3>
              <p>The topics you’re planning to cover.</p>
            </div>
            <Icon name="calendar" size={22} />
          </div>
          <div>
            <span className="step-number">02</span>
            <div>
              <h3>Notes and decisions</h3>
              <p>What you discussed and what you agreed on.</p>
            </div>
            <Icon name="note" size={22} />
          </div>
          <div>
            <span className="step-number">03</span>
            <div>
              <h3>Action items</h3>
              <p>The tasks, owners, and due dates.</p>
            </div>
            <Icon name="check-circle" size={22} />
          </div>
        </div>
      </section>
    </main>
  );
}
