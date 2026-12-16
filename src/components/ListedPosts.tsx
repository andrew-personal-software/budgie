import { ArticleRow } from "./ArticleRow";
import type { Listed } from "@/core/lists";

/** Posts on a list (Saved, Queue). */
export function ListedPosts({ items }: { items: Listed[] }) {
  return (
    <ul className="m-0 list-none p-0">
      {items.map((r) => (
        <ArticleRow key={r.itemId} href={r.originalHref} done={r.done} title={r.title} imageUrl={r.imageUrl} label={r.source} position={r.position}
          readerHref={r.readerHref} itemId={r.itemId} lists={r.lists} meta={[r.source, r.author].filter(Boolean).join(", ")} />
      ))}
    </ul>
  );
}
