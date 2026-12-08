import { Suspense } from "react";
import { ThreadsPage } from "@/components/threads/Threads";

// The open thread is in the address (?t=<id>), so the phone's back button returns to the list.
export default function Threads() {
  return (
    <Suspense>
      <ThreadsPage />
    </Suspense>
  );
}
