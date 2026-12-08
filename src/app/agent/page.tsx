"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The Agent page is now Workflow. Old links and bookmarks land there. */
export default function AgentRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/workflow"), [router]);
  return null;
}
