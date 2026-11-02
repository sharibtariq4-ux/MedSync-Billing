import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PLANNED_MODULES, findPlannedModule } from "../../../lib/planned-modules";
import PlannedModuleView from "./PlannedModuleView";

type Props = { params: Promise<{ module: string }> };

export function generateStaticParams() {
  return PLANNED_MODULES.map((plannedModule) => ({ module: plannedModule.slug }));
}

async function resolve(params: Props["params"]) {
  const { module: slug } = await params;
  const plannedModule = findPlannedModule(slug);
  if (!plannedModule) notFound();
  return plannedModule;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await resolve(params)).title };
}

export default async function PlannedModulePage({ params }: Props) {
  const plannedModule = await resolve(params);
  return <PlannedModuleView slug={plannedModule.slug} />;
}
