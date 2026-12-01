import { redirect } from "next/navigation";
import { getUser, githubEnabled } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";

export default async function SignInPage() {
  if (await getUser()) redirect("/chat");
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <AuthForm githubEnabled={githubEnabled} />
    </main>
  );
}
