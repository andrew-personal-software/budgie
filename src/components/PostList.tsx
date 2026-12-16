import { ArticleRow } from "./ArticleRow";
import type { List } from "@/core/lists";
import type { Post } from "@/core/posts";

type Props = {
  posts: Post[]; positions: Map<number, number>;
  /** The viewer's lists per item id; Save and Queue show only when given (a signed-in viewer). */
  lists?: Map<number, List[]>;
  /** Posts the viewer is done with, by item id: their titles are greyed. */
  done?: Set<number>;
};

/** An issue's posts, with the viewer's reader progress under each preview. */
export function PostList({ posts, positions, lists, done }: Props) {
  return (
    <ol className="m-0 list-none p-0">
      {posts.map((p) => (
        <ArticleRow key={p.impressionId} size="lg" done={done?.has(p.itemId)} href={p.href} title={p.title} imageUrl={p.imageUrl} label={p.source}
          position={positions.get(p.itemId)} readerHref={p.readerHref} itemId={p.itemId} lists={lists && (lists.get(p.itemId) ?? [])}
          meta={[p.source, p.author, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")} />
      ))}
    </ol>
  );
}
