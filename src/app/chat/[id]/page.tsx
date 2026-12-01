import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getChat, loadMessages } from "@/lib/chat-store";
import { Chat } from "@/components/chat";
import type { ChatUIMessage } from "@/lib/types";

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const chat = await getChat(user.id, id);
  if (!chat) notFound();
  const messages = (await loadMessages(chat.id)) as ChatUIMessage[];
  return <Chat key={chat.id} chatId={chat.id} initialMessages={messages} />;
}
