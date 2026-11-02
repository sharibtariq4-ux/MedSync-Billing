import { notFound } from "next/navigation";
import { PLANNED_MODULES, findPlannedModule } from "../../../lib/planned-modules";
import PlannedModuleView from "./PlannedModuleView";

type Props = { params: Promise<{ module: string }> };

export function generateStaticParams() {
  return PLANNED_MODULES.map((plannedModule) => ({ module: plannedModule.slug }));
}

// The tab title is rendered by PlannedModuleView: under Cache Components a
// params-based generateMetadata would block the route's static shell.
export default async function PlannedModulePage({ params }: Props) {
  const { module: slug } = await params;
  if (!findPlannedModule(slug)) notFound();
  return <PlannedModuleView slug={slug} />;
}
