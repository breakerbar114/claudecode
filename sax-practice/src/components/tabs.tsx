// One list of tabs, used by both the bottom bar and the home screen.
// To add or rename a tab, change it here and both places update.

type IconProps = { className?: string };

function ClockIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2.5M9 2h6" />
    </svg>
  );
}

function TunerIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <path d="M3 17a9 9 0 0 1 18 0" />
      <path d="M12 17l4-6" />
      <circle cx="12" cy="17" r="1.5" fill="currentColor" />
    </svg>
  );
}

function MetronomeIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={className} aria-hidden>
      <path d="M9 3h6l4 18H5L9 3z" />
      <path d="M12 16l5-9M7 16h10" />
    </svg>
  );
}

function PlansIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="4" y="4" width="16" height="17" rx="2" />
      <path d="M8 2v4M16 2v4M8 12l2 2 4-4" />
    </svg>
  );
}

export const tabs = [
  { href: "/practice", label: "Practice", blurb: "Timer, log, streak & fingerings", Icon: ClockIcon },
  { href: "/tuner", label: "Tuner", blurb: "See if you're sharp or flat", Icon: TunerIcon },
  { href: "/metronome", label: "Metronome", blurb: "Keep a steady beat", Icon: MetronomeIcon },
  { href: "/plans", label: "Plans", blurb: "Guided weekly practice", Icon: PlansIcon },
];
