import { defineRailway, github, project, service, volume } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "api";
export default defineRailway(() => {
  // Uploaded files live on this volume (UPLOAD_DIR=/data/storage). Keep it attached.
  const apiVolume = volume("api-volume", { sizeMB: 500, region: "iad" });
  const api = service("api", {
    source: github("sharibtariq4-ux/MedSync-Billing", { branch: "main", checkSuites: false, rootDirectory: "backend" }),
    build: { buildCommand: "npm ci --include=dev && npx prisma generate && npm run build", buildEnvironment: "V3", builder: "RAILPACK", watchPatterns: ["/backend/**"] },
    start: "node dist/main.js",
    healthcheck: "/api/v1/health",
    healthcheckTimeout: 120,
    preDeploy: "npx prisma migrate deploy",
    replicas: { "iad": 1 },
    deploy: { restartPolicyMaxRetries: 5 },
    volumeMounts: { "/data": apiVolume },
  });

  return project("medsync-billing", {
    variables: { managed: false },
    resources: [apiVolume, api],
  });
});
