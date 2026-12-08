// Admin portal › shared parts
// Part of this tab: A simple page frame (title, description, content) used by several Admin pages.
import type { ReactNode } from "react";
import WorkspacePage from "@/app/_portals/Shared/components/WorkspacePage";

export default function AdminSectionPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <WorkspacePage
      title={title}
      description={description}
    >
      {children}
    </WorkspacePage>
  );
}