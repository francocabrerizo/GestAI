import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { ContactsWorkspace } from "@/features/contacts/components/ContactsWorkspace";

export default function ContactsPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <ContactsWorkspace />
    </Suspense>
  );
}
