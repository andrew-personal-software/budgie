import { ActivityGraph } from "@/components/ActivityGraph";
import { DayActivities } from "@/components/ActivityList";
import { dayTitle, Empty, Page } from "@/components/ui";
import { activityDays } from "@/core/activity";
import { issueDateFor } from "@/core/clock";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

export const metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

/** The graph, then each day's posts and sources as cards, with what was done to each under it. */
export default async function Activity() {
  const viewer = await currentViewer();
  if (!viewer?.owner) {
    return (
      <Page title="Activity">
        <Empty>Activity shows the owner&apos;s reads.</Empty>
      </Page>
    );
  }
  const now = new Date();
  const today = issueDateFor(now);
  const days = await activityDays(db(), viewer, now);
  if (!days.length) {
    return <Page title="Activity"><Empty>Nothing here yet. Posts you open, save or queue show up here.</Empty></Page>;
  }
  return (
    <Page title="Activity">
      <ActivityGraph counts={Object.fromEntries(days.map((d) => [d.day, d.count]))} today={today} />
      {days.map((d) => (
        <section key={d.day} className="mb-8">
          <h2 className="mb-[.3rem] text-base font-semibold text-muted">
            <time dateTime={d.day}>{d.day === today ? "Today" : dayTitle(d.day, true)}</time>
          </h2>
          <DayActivities day={d} />
        </section>
      ))}
    </Page>
  );
}
