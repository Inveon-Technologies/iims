export function QuestionPicture({ slug, id }: { slug: string; id: string | null }) {
  if (!id) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private pictures must not pass through the shared image cache
    <img
      src={`/i/${slug}/questions/pictures/${id}`} alt="Picture for this question" loading="lazy"
      className="mt-2 max-h-96 max-w-full rounded-lg border border-stone-200"
    />
  );
}
