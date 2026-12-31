import { ListedPosts } from "@/components/ListedPosts";
import { Empty, Page } from "@/components/ui";
import { listed } from "@/core/lists";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

export const metadata = { title: "Saved" };
export const dynamic = "force-dynamic";

/** The viewer's saved posts, last saved first. Unsaving one keeps it here until the page reloads, so a slip is easy to undo. */
export default async function Saved() {
  const viewer = await currentViewer();
  const items = viewer ? await listed(db(), viewer, "saved") : [];
  return (
    <Page title="Saved">
      {items.length ? <ListedPosts items={items} />
        : <Empty>{viewer ? "Nothing saved yet. Open the ⋯ menu on a post and pick Save." : "Sign in to save posts."}</Empty>}
    </Page>
  );
}
