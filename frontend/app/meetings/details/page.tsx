import type { Metadata } from "next";
import { Suspense } from "react";
import { MeetingDetailsContent } from "../../components/meeting-details-content";
import { PageLoading } from "../../components/page-loading";

export const metadata: Metadata = { title: "Meeting details" };

export default function MeetingDetailsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MeetingDetailsContent />
    </Suspense>
  );
}
