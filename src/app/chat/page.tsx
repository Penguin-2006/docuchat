import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createChat } from "@/lib/chat-store";

export default async function NewChatPage() {
  const user = await requireUser();
  const id = await createChat(user.id);
  redirect(`/chat/${id}`);
}
