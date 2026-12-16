/** A picture, or the first letters of a name when there is none. */
export function Avatar({
  url,
  label,
  letters = 2,
  className,
}: {
  url: string | null;
  label: string;
  letters?: number;
  className: string;
}) {
  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden font-semibold uppercase ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        label.trim().slice(0, letters) || "?"
      )}
    </div>
  );
}
