import Link from "next/link";
import { Empty, listItem, Page } from "@/components/ui";
import { archiveRows } from "@/core/posts";
import { db } from "@/server/db";

export const metadata = { title: "Archive" };
export const dynamic = "force-dynamic";
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" });

export default async function Archive() {
  const rows = await archiveRows(db(), new Date());
  return (
    <Page title="Archive">
      {rows.length ? (
        <ul className="m-0 list-none p-0">
          {rows.map(({ day, n }) => (
            <li key={day} className={`flex justify-between py-[.7rem] ${listItem}`}>
              <Link href={`/issue/${day}`} className="text-[1.1rem] font-medium no-underline hover:underline">
                <time dateTime={day}>{day}</time>
              </Link>
              <span className="text-[.88rem] text-muted">
                {weekday.format(new Date(`${day}T12:00:00Z`))}, {n} post{n === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No issues yet.</Empty>
      )}
    </Page>
  );
}
