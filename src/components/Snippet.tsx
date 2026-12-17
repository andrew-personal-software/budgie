/** A search snippet: text between \u0002 and \u0003 is a match and shows bold. Rendered as text, so post content can't inject HTML. */
export function Snippet({ text }: { text: string }) {
  // Splitting on \u0002 gives [before, match\u0003after, ...]; stray markers are dropped.
  const [first, ...rest] = text.split("\u0002");
  return (
    <p className="m-0 mt-[.35rem] text-[.88rem] leading-normal text-muted wrap-break-word">
      {first.replaceAll("\u0003", "")}
      {rest.map((part, i) => {
        const [match, ...after] = part.split("\u0003");
        return <span key={i}><b className="font-semibold text-ink">{match}</b>{after.join("")}</span>;
      })}
    </p>
  );
}
