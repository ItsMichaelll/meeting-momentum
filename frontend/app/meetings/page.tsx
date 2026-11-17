import type { Metadata } from "next";
import { MeetingsContent } from "../components/meetings-content";

export const metadata: Metadata = { title: "Meetings" };
export default function MeetingsPage() {
  return <MeetingsContent />;
}
