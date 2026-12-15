import { ArticleRow } from "./ArticleRow";
import type { Post } from "@/core/posts";

/** An issue's posts, with the viewer's reader progress under each preview. */
export function PostList({ posts, positions }: { posts: Post[]; positions: Map<number, number> }) {
  return (
    <ol className="m-0 list-none p-0">
      {posts.map((p) => (
        <ArticleRow key={p.impressionId} size="lg" dimVisited href={p.href} title={p.title} imageUrl={p.imageUrl} label={p.source}
          position={positions.get(p.itemId)} readerHref={p.readerHref}
          meta={[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")} />
      ))}
    </ol>
  );
}
