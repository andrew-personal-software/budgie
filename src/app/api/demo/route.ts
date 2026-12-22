import { DEMO } from "@/demo/flag";
import { syncVisitor } from "@/demo/visitor";

// The demo's DemoBar calls this after each page: changes a page render made reach the visitor's cookies.
export async function POST(): Promise<Response> {
  if (!DEMO) return new Response("Not Found", { status: 404 });
  await syncVisitor();
  return new Response(null, { status: 204 });
}
