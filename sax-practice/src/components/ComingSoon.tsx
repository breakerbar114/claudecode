// A temporary placeholder shown on tabs we haven't built yet.
// Each later build step replaces one of these with the real feature.

type Props = {
  title: string;
  step: number;
  description: string;
};

export default function ComingSoon({ title, step, description }: Props) {
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <div className="rounded-2xl border-2 border-dashed border-line bg-surface p-6 text-center">
        <p className="text-4xl" aria-hidden>
          🎷
        </p>
        <p className="mt-2 font-semibold">Coming in build step {step}</p>
        <p className="mt-1 text-sm text-muted">{description}</p>
      </div>
    </section>
  );
}
