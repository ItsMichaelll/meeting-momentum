import { Icon } from "./icons";

export function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="art-orbit orbit-one" />
      <div className="art-orbit orbit-two" />
      <svg className="art-star star-one" viewBox="0 0 44 44">
        <path
          d="M22 2c0 14-6 20-20 20 14 0 20 6 20 20 0-14 6-20 20-20C28 22 22 16 22 2Z"
          fill="currentColor"
        />
      </svg>
      <div className="art-meeting">
        <div className="art-meeting-heading">
          <span className="art-calendar">
            <span>THU</span>
            <b>22</b>
          </span>
          <span className="art-dots">···</span>
        </div>
        <h2>Weekly check-in</h2>
        <p>
          10:00 AM <span>·</span> 30 minutes
        </p>
        <div className="art-rule" />
        <div className="art-agenda">
          <span>
            <i className="art-checkbox checked">
              <Icon name="check" size={12} />
            </i>
            Introductions
          </span>
          <span>
            <i className="art-checkbox checked">
              <Icon name="check" size={12} />
            </i>
            Updates
          </span>
          <span>
            <i className="art-checkbox" />
            Planning next steps
          </span>
        </div>
        <div className="art-meeting-foot">
          <div className="art-faces">
            <span className="face face-one" />
            <span className="face face-two" />
            <span className="face face-three" />
            <span className="face-plus">+1</span>
          </div>
        </div>
      </div>
      <div className="art-reminder">
        <span className="reminder-icon">
          <Icon name="check" size={19} />
        </span>
        <span>
          <strong>Clear action items</strong>
          <small>Follow up with John Doe</small>
        </span>
      </div>
    </div>
  );
}
