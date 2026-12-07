import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { ChatWorkspace } from "@/features/chat/components/ChatWorkspace";

interface ChatPageProps {
  searchParams: Promise<{
    conversationId?: string;
    contactId?: string;
    startChat?: string;
  }>;
}

export default async function ChatPage({ searchParams }: ChatPageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <ChatWorkspace
        initialConversationId={params.conversationId}
        initialContactId={params.contactId}
        startNewChat={params.startChat === "1"}
      />
    </Suspense>
  );
}
