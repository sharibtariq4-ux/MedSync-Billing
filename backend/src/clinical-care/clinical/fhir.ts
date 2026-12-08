// API › Clinical care › clinical · helper · used by: Doctor and Patient (health record)
// What it does: The patient's record as a FHIR R4 collection, the standard format for sharing health records.
import { createHash } from "node:crypto";
import type { ClinicalItem, Encounter, EncounterAmendment, EncounterDiagnosis, LabOrder, Patient, VitalSigns } from "@prisma/client";
import type { LabResult } from "./health-record.service";

type Source = {
  patient: Patient & { organization: { name: string; phone: string | null } };
  items: ClinicalItem[];
  labs: LabOrder[];
  vitals: VitalSigns[];
  encounters: Array<Encounter & { provider: { fullName: string }; diagnoses: EncounterDiagnosis[]; amendments: EncounterAmendment[] }>;
};
type Resource = { resourceType: string; id: string } & Record<string, unknown>;

/** A stable UUID for one of our ids: entries in a bundle refer to each other by UUID. */
function urn(id: string): string {
  const hex = createHash("sha256").update(`medsync:${id}`).digest("hex");
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const day = (date: Date | null | undefined) => date?.toISOString().slice(0, 10);
const withDot = (code: string) => (code.length > 3 && !code.includes(".") ? `${code.slice(0, 3)}.${code.slice(3)}` : code);
const ICD10 = "http://hl7.org/fhir/sid/icd-10-cm";
const LOINC = "http://loinc.org";
const TERMINOLOGY = "http://terminology.hl7.org/CodeSystem";
const concept = (text: string, system?: string, code?: string | null) => ({ ...(system && code ? { coding: [{ system, code }] } : {}), text });

const VITALS: Array<[keyof VitalSigns, string, string, string, string]> = [
  ["pulse", "8867-4", "Heart rate", "beats/minute", "/min"],
  ["respiratoryRate", "9279-1", "Respiratory rate", "breaths/minute", "/min"],
  ["temperatureF", "8310-5", "Body temperature", "°F", "[degF]"],
  ["spo2", "2708-6", "Oxygen saturation", "%", "%"],
  ["weightLb", "29463-7", "Body weight", "lb", "[lb_av]"],
  ["heightIn", "8302-2", "Body height", "in", "[in_i]"],
  ["painScore", "72514-3", "Pain severity (0-10)", "score", "{score}"],
];

/** Drops undefined, null and empty values, which FHIR doesn't allow. */
function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact).filter((item) => item !== undefined && item !== null) as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const entries = Object.entries(value).map(([key, item]) => [key, compact(item)] as const)
      .filter(([, item]) => item !== undefined && item !== null && item !== "" && !(Array.isArray(item) && !item.length) && !(typeof item === "object" && !Array.isArray(item) && !Object.keys(item as object).length));
    return Object.fromEntries(entries) as T;
  }
  return value;
}

/** The patient's record as a FHIR R4 collection, the standard format for sharing health records. */
export function fhirBundle({ patient, items, labs, vitals, encounters }: Source) {
  const subject = { reference: urn(patient.id), display: `${patient.firstName} ${patient.lastName}` };
  const resources: Resource[] = [];
  const sex = (patient.sex ?? "").toLowerCase();
  resources.push({
    resourceType: "Patient",
    id: patient.id,
    name: [{ family: patient.lastName, given: [patient.firstName] }],
    gender: sex.startsWith("m") ? "male" : sex.startsWith("f") || sex.startsWith("w") ? "female" : "unknown",
    birthDate: day(patient.dateOfBirth),
    telecom: [patient.phone && { system: "phone", value: patient.phone }, patient.email && { system: "email", value: patient.email }].filter(Boolean),
    address: patient.address || patient.city ? [{ line: patient.address ? [patient.address] : [], city: patient.city, state: patient.region, postalCode: patient.postalCode }] : [],
    contact: patient.emergencyContactName
      ? [{ relationship: patient.emergencyContactRelationship ? [{ text: patient.emergencyContactRelationship }] : [], name: { text: patient.emergencyContactName }, telecom: patient.emergencyContactPhone ? [{ system: "phone", value: patient.emergencyContactPhone }] : [] }]
      : [],
    managingOrganization: { display: patient.organization.name },
  });

  for (const item of items) {
    const note = item.notes ? [{ text: item.notes }] : [];
    if (item.kind === "ALLERGY") {
      const severity = (item.severity ?? "").toLowerCase();
      resources.push({
        resourceType: "AllergyIntolerance", id: item.id, patient: subject, code: concept(item.name),
        clinicalStatus: { coding: [{ system: `${TERMINOLOGY}/allergyintolerance-clinical`, code: item.status === "ACTIVE" ? "active" : "inactive" }] },
        onsetDateTime: day(item.startDate), recordedDate: item.createdAt.toISOString(), note,
        reaction: item.reaction ? [{ manifestation: [{ text: item.reaction }], severity: ["mild", "moderate", "severe"].includes(severity) ? severity : undefined }] : [],
      });
    } else if (item.kind === "MEDICATION") {
      resources.push({
        resourceType: "MedicationStatement", id: item.id, subject, status: item.status === "ACTIVE" ? "active" : "stopped",
        medicationCodeableConcept: concept(item.name), effectivePeriod: { start: day(item.startDate), end: day(item.endDate) }, note,
        dosage: item.dose || item.route || item.frequency ? [{ text: [item.dose, item.route, item.frequency].filter(Boolean).join(", "), route: item.route ? { text: item.route } : undefined }] : [],
      });
    } else if (item.kind === "PROBLEM") {
      const status = item.status === "RESOLVED" ? "resolved" : item.status === "ACTIVE" ? "active" : "inactive";
      resources.push({
        resourceType: "Condition", id: item.id, subject, code: concept(item.name, ICD10, item.code ? withDot(item.code) : null),
        clinicalStatus: { coding: [{ system: `${TERMINOLOGY}/condition-clinical`, code: status }] },
        category: [{ coding: [{ system: `${TERMINOLOGY}/condition-category`, code: "problem-list-item" }] }],
        onsetDateTime: day(item.startDate), abatementDateTime: status === "active" ? undefined : day(item.endDate), note,
      });
    } else if (item.kind === "IMMUNIZATION") {
      resources.push({
        resourceType: "Immunization", id: item.id, patient: subject, status: "completed",
        vaccineCode: concept(item.name, "http://hl7.org/fhir/sid/cvx", item.code),
        occurrenceDateTime: day(item.startDate), lotNumber: item.lotNumber, note,
        manufacturer: item.manufacturer ? { display: item.manufacturer } : undefined, site: item.site ? { text: item.site } : undefined,
      });
    }
  }
  // Free-text history that hasn't been entered as separate items.
  for (const [field, title] of [["allergies", "Allergies (free text)"], ["medications", "Medications (free text)"], ["medicalHistory", "Medical history (free text)"]] as const) {
    const text = patient[field]?.trim();
    if (text) resources.push({ resourceType: "Observation", id: `${patient.id}-${field}`, status: "final", subject, code: { text: title }, valueString: text });
  }

  for (const row of vitals) {
    const base = {
      resourceType: "Observation", status: "final", subject, effectiveDateTime: row.recordedAt.toISOString(),
      category: [{ coding: [{ system: `${TERMINOLOGY}/observation-category`, code: "vital-signs" }] }],
    };
    if (row.systolic !== null && row.diastolic !== null) {
      const part = (code: string, text: string, value: number) => ({ code: concept(text, LOINC, code), valueQuantity: { value, unit: "mmHg", system: "http://unitsofmeasure.org", code: "mm[Hg]" } });
      resources.push({ ...base, id: `${row.id}-bp`, code: concept("Blood pressure", LOINC, "85354-9"), component: [part("8480-6", "Systolic", row.systolic), part("8462-4", "Diastolic", row.diastolic)] });
    }
    for (const [field, code, text, unit, ucum] of VITALS) {
      if (row[field] === null) continue;
      resources.push({ ...base, id: `${row.id}-${field}`, code: concept(text, LOINC, code), valueQuantity: { value: Number(row[field]), unit, system: "http://unitsofmeasure.org", code: ucum } });
    }
  }

  for (const lab of labs) {
    const results = lab.results as unknown as LabResult[];
    const done = lab.status === "RESULTED" || lab.status === "REVIEWED";
    const FLAG = { NORMAL: "N", LOW: "L", HIGH: "H", ABNORMAL: "A" } as const;
    if (!done) {
      resources.push({ resourceType: "ServiceRequest", id: lab.id, status: "active", intent: "order", subject, code: { text: lab.tests.join(", ") }, authoredOn: lab.createdAt.toISOString() });
      continue;
    }
    const ids = results.map((_, index) => `${lab.id}-${index + 1}`);
    results.forEach((result, index) => resources.push({
      resourceType: "Observation", id: ids[index], status: lab.status === "REVIEWED" ? "final" : "preliminary", subject,
      category: [{ coding: [{ system: `${TERMINOLOGY}/observation-category`, code: "laboratory" }] }],
      code: { text: result.name }, effectiveDateTime: lab.resultedAt?.toISOString(),
      // Results are typed as text ("<5", "Negative"), so they stay text.
      valueString: [result.value, result.unit].filter(Boolean).join(" "),
      referenceRange: result.range ? [{ text: result.range }] : [],
      interpretation: [{ coding: [{ system: `${TERMINOLOGY}/v3-ObservationInterpretation`, code: FLAG[result.flag] }] }],
    }));
    resources.push({
      resourceType: "DiagnosticReport", id: lab.id, status: lab.status === "REVIEWED" ? "final" : "preliminary", subject,
      code: { text: lab.tests.join(", ") }, issued: lab.resultedAt?.toISOString(), conclusion: lab.reviewNote,
      performer: lab.labName ? [{ display: lab.labName }] : [], result: ids.map((id) => ({ reference: urn(id) })),
    });
  }

  for (const visit of encounters) {
    resources.push({
      resourceType: "Encounter", id: visit.id, status: "finished", class: { system: `${TERMINOLOGY}/v3-ActCode`, code: "AMB" }, subject,
      period: { start: visit.serviceAt.toISOString() }, participant: [{ individual: { display: visit.provider.fullName } }],
      reasonCode: [...(visit.chiefComplaint ? [{ text: visit.chiefComplaint }] : []), ...visit.diagnoses.map((diagnosis) => concept(diagnosis.description ?? diagnosis.code, ICD10, withDot(diagnosis.code)))],
    });
    const text = [
      ["Reason for visit", visit.chiefComplaint], ["Note", visit.clinicalNote], ["Assessment", visit.assessment], ["Plan", visit.plan],
      ...visit.amendments.map((amendment) => [`Amended ${amendment.createdAt.toISOString()}`, amendment.reason]),
    ].filter(([, value]) => value).map(([label, value]) => `${label}:\n${value}`).join("\n\n");
    if (text) {
      resources.push({
        resourceType: "DocumentReference", id: `${visit.id}-note`, status: "current", subject, type: concept("Progress note", LOINC, "11506-3"),
        date: (visit.signedAt ?? visit.serviceAt).toISOString(), author: [{ display: visit.provider.fullName }],
        content: [{ attachment: { contentType: "text/plain; charset=utf-8", data: Buffer.from(text, "utf8").toString("base64") } }],
      });
    }
  }

  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: new Date().toISOString(),
    entry: resources.map((resource) => ({ fullUrl: urn(resource.id), resource: compact(resource) })),
  };
}
