import { permanentRedirect } from "next/navigation";

// The archive is now the Newsletter page.
export default function Archive() {
  permanentRedirect("/newsletter");
}
