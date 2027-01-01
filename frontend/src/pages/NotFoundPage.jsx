import { Link, useLocation } from "react-router-dom";
import { ArrowRight, BrainCircuit, Cpu, LayoutDashboard, Radar } from "lucide-react";
import { PageHeader } from "../components/ui";

const DESTINATIONS = [
  {
    to: "/",
    label: "Overview",
    hint: "See how the whole fleet is doing and which engine needs attention next.",
    icon: LayoutDashboard,
  },
  {
    to: "/engines",
    label: "Engines",
    hint: "Search and filter all 100 engines in one clear list.",
    icon: Radar,
  },
  {
    to: "/twin",
    label: "Digital twin",
    hint: "Run an engine forward and see where the clues point in 3D.",
    icon: Cpu,
  },
  {
    to: "/model",
    label: "How it works",
    hint: "How the estimates are made, how accurate they are and where the limits are.",
    icon: BrainCircuit,
  },
];

export default function NotFoundPage() {
  const location = useLocation();

  return (
    <div className="page-flow notfound-page">
      <PageHeader
        eyebrow="Page not found"
        title="We couldn't find that page"
        description="The address may have been mistyped, or the page may have moved. Let's get you back to something useful."
        meta={
          <span className="path-chip">
            You asked for <strong>{location.pathname}</strong>
          </span>
        }
      />

      <section className="notfound-panel glass" aria-labelledby="notfound-help-title">
        <div className="notfound-code" aria-hidden="true">
          <span>4</span>
          <span className="notfound-zero">
            <i />
          </span>
          <span>4</span>
        </div>
        <div className="notfound-copy">
          <p className="panel-kicker">Try one of these instead</p>
          <h2 id="notfound-help-title">Where would you like to go?</h2>
          <p>
            You can jump back to the overview, or search for any engine from the bar at the top by pressing the{" "}
            <kbd>/</kbd> key.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to overview <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <div className="notfound-grid">
        {DESTINATIONS.map((item) => (
          <Link to={item.to} className="notfound-card glass" key={item.to}>
            <span className="notfound-card-icon" aria-hidden="true">
              <item.icon size={18} />
            </span>
            <span className="notfound-card-main">
              <strong>{item.label}</strong>
              <small>{item.hint}</small>
            </span>
            <ArrowRight size={15} className="notfound-card-arrow" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}
