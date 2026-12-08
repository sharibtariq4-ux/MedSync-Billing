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