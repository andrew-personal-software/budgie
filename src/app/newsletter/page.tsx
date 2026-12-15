import { permanentRedirect } from "next/navigation";

// The archive is now the past days under the landing page.
export default function Newsletter() {
  permanentRedirect("/");
}
