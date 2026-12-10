import { Page } from "@/components/ui";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Log in" };

export default function Login() {
  return (
    <Page title="Log in" lede="Logging in turns on thumbs and source editing.">
      <LoginForm />
    </Page>
  );
}
