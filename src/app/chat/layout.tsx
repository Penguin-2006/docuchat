import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listChats } from "@/lib/chat-store";
import { DocumentsPanel } from "@/components/documents-panel";
import { SignOutButton } from "@/components/sign-out-button";

export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const chats = await listChats(user.id);
  return (
    <div className="flex h-screen">
      <aside className="flex w-72 shrink-0 flex-col border-r border-neutral-200">
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
          <Link href="/chat" className="font-semibold">
            DocuChat
          </Link>
          <Link href="/chat" className="rounded-md border border-neutral-300 px-2 py-1 text-sm hover:bg-neutral-50">
            New chat
          </Link>
        </div>
        <DocumentsPanel />
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          <p className="px-2 pb-1 text-xs font-medium uppercase text-neutral-500">Chats</p>
          {chats.map((chat) => (
            <Link
              key={chat.id}
              href={`/chat/${chat.id}`}
              className="block truncate rounded px-2 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100"
            >
              {chat.title}
            </Link>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-neutral-200 px-4 py-3 text-sm">
          <span className="truncate text-neutral-600">{user.email}</span>
          <div className="flex gap-3">
            <Link href="/stats" className="text-neutral-600 hover:underline">
              Stats
            </Link>
            <SignOutButton />
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
